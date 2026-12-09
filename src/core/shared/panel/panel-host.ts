/** The parent host as the panel names it in labels, hints and About. */
export interface PanelHost {
  /** The host's ID, which the console sends in `X-Host`. */
  id: string;
  /** The host's product name, such as "Codex". */
  name: string;
  /** The display name of the plugin installed in the host. */
  plugin: string;
  /** The tool the host's agent calls to open the panel. */
  panelTool: string;
}

/**
 * The quoted placeholder in the panel page that the service replaces with the
 * serving host's `PanelHost` as JSON.
 */
export const panelHostPlaceholder = '"__PANEL_HOST__"';
