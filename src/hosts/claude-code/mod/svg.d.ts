/** The build inlines an SVG file as its source. */
declare module "*.svg" {
  const source: string;
  export default source;
}
