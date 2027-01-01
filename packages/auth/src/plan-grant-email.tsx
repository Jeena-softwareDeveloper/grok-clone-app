/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@rakazo/adapter-kit";
import { Text } from "react-email";
import { Button, emailText, message } from "./email.js";

/** Tells the owner an admin put a plan on their account, with no charge. */
export function planGrantEmail(
  to: string,
  grant: { plan: string; endsAt: Date; url: string },
  locale = "en",
): Promise<TransactionalEmail> {
  const say = emailText(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    grant.endsAt,
  );
  const values = { plan: grant.plan, date };
  return message(
    to,
    locale,
    say("Your Jeenora Desk plan is now {plan}", values),
    <>
      <Text>{say("{plan} access is on until {date}. Nothing was charged.", values)}</Text>
      <Button href={grant.url}>{say("Open Jeenora Desk")}</Button>
    </>,
  );
}
