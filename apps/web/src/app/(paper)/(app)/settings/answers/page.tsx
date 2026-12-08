import type { Metadata } from "next";
import { Suspense } from "react";
import { RetryButton } from "@/components/firm/retry-button";
import { AnswerSettings, AnswerSettingsSignIn } from "@/components/settings/answer-settings";
import { SettingsForm } from "@/components/settings/settings-form";
import { PageFrame } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { ANSWER_SETTINGS_LOAD_FAILED } from "@/lib/answer-settings-copy";
import { navFeatures } from "@/lib/checks-server";
import { tryLoad } from "@/lib/firm";
import { currentMember, foundationOn } from "@/lib/member";
import { getPreferencesAction, listMemoriesAction } from "./actions";

export const metadata: Metadata = { title: "Settings" };

/**
 * Theme and default mode, open to a visitor: they only use this browser's storage. With the firm database
 * on, the account's "Answers" and "Remembered" follow: a member's own, or the sign-in prompt for a visitor.
 */
export default function Page() {
  const env = process.env;
  return (
    <>
      {withMember(
        <PageFrame title="Settings" nav={navFeatures(env)}>
          <SettingsForm>
            {foundationOn(env) ? (
              <Suspense fallback={null}>
                <AccountSettings />
              </Suspense>
            ) : null}
          </SettingsForm>
        </PageFrame>,
      )}
    </>
  );
}

/** Request-time: the member's answer settings and remembered items, read before the sections render. */
async function AccountSettings() {
  const member = await currentMember();
  if (!member) return <AnswerSettingsSignIn />;
  const loaded = await tryLoad(async () => {
    const [preferences, memories] = await Promise.all([
      getPreferencesAction(),
      listMemoriesAction(),
    ]);
    return { preferences, memories };
  });
  if (!loaded.ok) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4">
        <p className="text-base">{ANSWER_SETTINGS_LOAD_FAILED}</p>
        <RetryButton />
      </div>
    );
  }
  return <AnswerSettings preferences={loaded.value.preferences} memories={loaded.value.memories} />;
}
