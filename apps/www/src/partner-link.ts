import { rememberPartnerClickId } from "@rakazo/core/signup-attribution";

/** Records a partner click id when a visit already carries one. */
export async function rememberPartnerVisit(browser: Window): Promise<void> {
  rememberPartnerClickId(browser, new URL(browser.location.href).searchParams.get("dub_id"));
}
