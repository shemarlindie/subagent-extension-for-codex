import { useContext, useEffect, useState } from "react";

import type { AboutInfo } from "../../../core/shared/about/types.ts";
import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import { providerDefinitions } from "../../../core/shared/providers/registry.ts";
import { parentHost } from "../../app/parent-host.ts";
import { useController } from "../../app/state/controller-context.tsx";
import { Button } from "../../shared/components/button/button.tsx";
import { Icon } from "../../shared/components/icons/icons.tsx";
import { LoadingSwap } from "../../shared/components/loading-skeleton/loading-swap.tsx";
import { errorMessage } from "../../shared/utils/error-message.ts";
import { SettingsSearchContext } from "./search/settings-search-context.ts";
import type { settingsSearch } from "./search/settings-search.ts";
import { SettingsAboutContent } from "./settings-about-content.tsx";
import { aboutSearchMatches } from "./settings-about-search.ts";
import { SettingsAboutSkeleton } from "./settings-about-skeleton.tsx";
import type { SettingsSectionView } from "./settings-sections.tsx";

export function aboutSection(
  search: ReturnType<typeof settingsSearch>,
  selected: string | undefined,
  enabled: string[] | undefined,
  // The saved default provider, which the product line names.
  provider: string | undefined,
): SettingsSectionView {
  // Until settings load, assume only the default worker is enabled.
  const shown = enabled ?? [providerDefinitions()[0].id];

  const providers = providerDefinitions().flatMap(
    ({ id, metadata: { displayName, cliName } }) =>
      cliName && shown.includes(id) ? [{ displayName, cliName }] : [],
  );

  const matches = aboutSearchMatches(search, providers);

  return {
    id: "about",
    title: "About",
    hidden: !matches,
    matches,
    score: 3,
    content:
      selected === "about" || (search.active && matches) ? (
        <SettingsAbout
          providers={providers.map(({ displayName }) => displayName)}
          worker={provider && providerMetadata(provider)?.displayName}
        />
      ) : null,
  };
}

/** Read only diagnostics, loaded only while the About section is visible. */
function SettingsAbout({
  providers,
  worker,
}: {
  providers: string[];
  worker?: string;
}) {
  const controller = useController();
  const [info, setInfo] = useState<AboutInfo>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const searching = useContext(SettingsSearchContext).active;

  useEffect(() => {
    let current = true;

    // A previous release's service has no providers, only Claude fields.
    controller
      .tool<
        Omit<AboutInfo, "providers"> & Partial<Pick<AboutInfo, "providers">>
      >("app_get_about", { refresh: attempt > 0 })
      .then(
        (result) => {
          if (current) {
            setInfo({ ...result, providers: result.providers ?? {} });
            setPending(false);
          }
        },
        (reason: unknown) => {
          if (current) {
            setError(errorMessage(reason));
            setPending(false);
          }
        },
      );

    return () => {
      current = false;
    };
  }, [controller, attempt]);

  function retry() {
    setError(undefined);
    setPending(true);
    setAttempt((value) => value + 1);
  }

  return (
    <div className="settings-about">
      {!searching && (
        <div className="settings-about-product">
          <span className="settings-about-mark">
            <Icon name="quiet-constellation" size={28} />
          </span>
          <div>
            <h3>{parentHost.plugin}</h3>
            <p className="muted">
              Delegate {worker ? `to ${worker} ` : ""}without leaving{" "}
              {parentHost.name}.
            </p>
          </div>
        </div>
      )}
      {error && !info ? (
        <div className="settings-about-error">
          <p className="form-error" role="alert">
            {error}
          </p>
          <Button onClick={retry}>Retry</Button>
        </div>
      ) : (
        <LoadingSwap
          loading={!info}
          skeleton={<SettingsAboutSkeleton providers={providers} />}
        >
          {info && (
            <SettingsAboutContent
              info={info}
              pending={pending}
              error={error}
              onRecheck={retry}
            />
          )}
        </LoadingSwap>
      )}
    </div>
  );
}
