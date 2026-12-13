import type { Browser } from "@playwright/test";

/** Mark changed pixels in red over a faded copy of the new view. */
export async function compare(browser: Browser, before: Buffer, after: Buffer) {
  const page = await browser.newPage();

  const result = await page.evaluate(
    async (urls) => {
      const [a, b] = await Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();

          return image;
        }),
      );

      if (!a || !b) throw new Error("Missing capture image");

      const canvas = document.createElement("canvas");
      // Targets can grow or shrink between revisions.
      const width = Math.max(a.width, b.width);
      const height = Math.max(a.height, b.height);
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Missing canvas context");

      ctx.drawImage(a, 0, 0);
      const left = ctx.getImageData(0, 0, width, height);
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(b, 0, 0);
      const right = ctx.getImageData(0, 0, width, height);

      // Each pixel occupies four consecutive RGBA bytes.
      const oldPixels = new Uint32Array(left.data.buffer);
      const newPixels = new Uint32Array(right.data.buffer);
      let changed = 0;

      for (const [index, color] of newPixels.entries()) {
        if (color === oldPixels[index]) {
          right.data[index * 4 + 3] = 80;
        } else {
          right.data.set([229, 29, 62, 255], index * 4);
          changed++;
        }
      }

      ctx.putImageData(right, 0, 0);

      return { changed, image: changed ? canvas.toDataURL() : "" };
    },
    [before, after].map(
      (png) => "data:image/png;base64," + png.toString("base64"),
    ),
  );

  return {
    changed: result.changed,
    diff: Buffer.from(
      result.image.slice(result.image.indexOf(",") + 1),
      "base64",
    ),
  };
}
