import { splitModel } from "../../../../../core/shared/providers/model-provider.ts";
import { settingAt } from "../../../../../core/shared/settings/setting-path.ts";
import { scalarText, titleCase } from "../../../../../core/shared/text.ts";
import type { Controller } from "../../../../app/state/controller.ts";
import { quote } from "../../../../app/state/undo-history.ts";
import type { DelegateValues } from "../../delegate-values.ts";

const SETTING_NAMES = { model: "model", reasoning_effort: "reasoning" };

/** The draft fields a pick's undo can put back. */
const DRAFT_FIELDS = ["profile", "model", "reasoning_effort"] as const;

export type ProfileDraft = Pick<DelegateValues, (typeof DRAFT_FIELDS)[number]>;

/**
 * A choice as a label, when the chip gives none: models read as their ID,
 * and levels read "High".
 */
function choiceName(name: keyof typeof SETTING_NAMES, value: string) {
  if (!value || value === "default") return "Default";

  return name === "model" ? splitModel(value).model : titleCase(value);
}

/** The composer's draft, as a pick reads and changes it. */
type DraftForm = {
  read(): ProfileDraft;
  write(values: Partial<ProfileDraft>): void;
};

type ProfileChoice = {
  name: keyof typeof SETTING_NAMES;
  value: string;
  /** Names the choice in the undo message, if given. */
  label?: string;
};

/**
 * Sets a profile setting in the draft and saves the choice as the selected
 * profile's default. Returns why a save failed.
 *
 * Undo saves the previous default and puts the draft back as it was before
 * the pick, while the draft still shows the pick on the same profile. A model
 * pick's undo also restores reasoning, which the new model may have reset.
 */
export function chooseProfileSetting(
  controller: Controller,
  form: DraftForm,
  { name, value, label }: ProfileChoice,
) {
  // Fields this setting's undo restores, and the ones that tell whether the
  // draft still shows the pick.
  const restored: (keyof ProfileDraft)[] =
    name === "model" ? [...DRAFT_FIELDS] : [name];

  const compared: (keyof ProfileDraft)[] = ["profile", name];

  const savedSetting = (profile: string) => {
    const defaults = controller.newTasks.savedDefaults();
    if (!defaults) return undefined;

    const setting = settingAt(defaults, `models.profiles.${profile}.${name}`);

    return scalarText(setting) || (name === "model" ? "" : "default");
  };

  const before = form.read();
  const { profile } = before;
  form.write({ [name]: value });
  const after = form.read();

  // Saves `to`, failing with the reason, then moves the draft from one
  // snapshot to the other if it still shows the first.
  const save = async (to: string, from: ProfileDraft, next: ProfileDraft) => {
    const failure = await controller.newTasks.saveProfileSetting(
      profile,
      name,
      to,
    );

    if (failure) throw new Error(failure);
    const current = form.read();
    if (compared.some((key) => current[key] !== from[key])) return;
    form.write(Object.fromEntries(restored.map((key) => [key, next[key]])));
  };

  // An earlier save may have failed while this one waited, so undo returns
  // to the default saved when this save starts.
  let saved = (profile && savedSetting(profile)) ?? value;

  const start = () => {
    saved = (profile && savedSetting(profile)) ?? saved;

    return controller.newTasks.saveProfileSetting(profile, name, value);
  };

  const changed = DRAFT_FIELDS.some((key) => before[key] !== after[key]);
  if (!profile || !changed) return start();

  return controller.undo.change(start, (failure) =>
    failure || saved === value
      ? undefined
      : {
          label: `Set the ${titleCase(profile)} profile's ${SETTING_NAMES[name]} to ${quote(label ?? choiceName(name, value))}`,
          undo: () => save(saved, after, before),
          redo: () => save(value, before, after),
        },
  );
}
