import { TRIAL_DAYS } from "@rakazo/contracts";

/**
 * The policy pages, written as templates for the operator's legal review. One source feeds the
 * HTML page and its Markdown twin. Text may link with `[label](url)`.
 */
export type LegalSection = { heading: string; paragraphs?: string[]; items?: string[] };
export type LegalPage = {
  slug: "privacy" | "terms" | "refund-policy";
  title: string;
  description: string;
  updated: string;
  sections: LegalSection[];
};

const EMAIL = "[support@jeenora.com](mailto:support@jeenora.com)";
const UPDATED = "24 December 2026";

export const LEGAL_PAGES: Record<LegalPage["slug"], LegalPage> = {
  privacy: {
    slug: "privacy",
    title: "Privacy policy",
    description:
      "What the hosted Jeenora Desk service collects, who receives it, and how to control it.",
    updated: UPDATED,
    sections: [
      {
        heading: "What we collect",
        items: [
          "Account details: your email address, name and sign-in method.",
          "Your content: the chats, files, memories, routines and settings you and your bots create.",
          "Billing records: your plan, invoices and payment status. We do not store card numbers.",
          "Technical data: device and app version, and logs needed to keep the service secure and working.",
        ],
      },
      {
        heading: "How we use it",
        paragraphs: [
          "To run the service for you, secure it, bill you, and answer your requests. We do not sell your data and we do not use your content to train models.",
        ],
      },
      {
        heading: "Who receives it",
        paragraphs: [
          "Your content is sent only to the providers that make a feature work, and only for that:",
        ],
        items: [
          "Model, voice and memory providers you or your workspace choose. Each one's own privacy policy applies, and the app links to it before it first sends them your data.",
          "Integrations you connect, such as email or calendars, when a bot uses them.",
          "Payment providers, who handle your payment details and tell us whether a payment worked.",
          "Infrastructure providers that host the service and send its email.",
        ],
      },
      {
        heading: "Your choices",
        items: [
          "Change or turn off AI data sharing per provider in Settings.",
          "Export your data and delete your account in Settings.",
          `Ask us to access, correct or erase what we hold about you at ${EMAIL}.`,
        ],
      },
      {
        heading: "Retention",
        paragraphs: [
          "We keep your content until you delete it or your account. Billing records are kept as long as the law requires. Backups are removed on a rolling schedule.",
        ],
      },
      {
        heading: "Security",
        paragraphs: [
          "Content is encrypted in transit and at rest, access is limited to what the service needs, and secrets you give bots are kept in an encrypted vault.",
        ],
      },
      {
        heading: "Cookies",
        paragraphs: [
          "We use cookies only to keep you signed in and remember settings. We do not use advertising cookies in the app.",
        ],
      },
      {
        heading: "Changes and contact",
        paragraphs: [
          `We post changes here and tell you about ones that matter. Questions: ${EMAIL}. Self-hosted installs keep their data on the operator's own servers, and the operator's policy applies there.`,
        ],
      },
    ],
  },
  terms: {
    slug: "terms",
    title: "Terms of service",
    description: "The terms for using the hosted Jeenora Desk service.",
    updated: UPDATED,
    sections: [
      {
        heading: "The service",
        paragraphs: [
          "Jeenora Desk lets you create AI bots that work on your behalf, with their own chats, tools, computers and routines. These terms cover the hosted service. The open source software is licensed separately under its own license, and running it yourself is not covered here.",
        ],
      },
      {
        heading: "Your account",
        items: [
          "You must be old enough to form a binding contract where you live.",
          "Keep your sign-in details safe. You are responsible for what happens under your account.",
          "Tell us at once if you think someone else has access.",
        ],
      },
      {
        heading: "Your content",
        paragraphs: [
          "What you and your bots create and upload stays yours. You give us the right to store, process and send it to the model, voice and integration providers you choose, only to run the service for you. How we handle it is in the [privacy policy](/privacy/).",
        ],
      },
      {
        heading: "What bots do",
        paragraphs: [
          "Bots act on instructions you give them and on the tools and accounts you connect. You are responsible for what you ask them to do and for the approvals you give. AI output can be wrong, so check anything important before you rely on it.",
        ],
      },
      {
        heading: "Acceptable use",
        paragraphs: [
          "Do not use the service to break the law, harm others, send spam, attack other systems, or get around limits and security. We can suspend an account that does.",
        ],
      },
      {
        heading: "Payment",
        paragraphs: [
          "Paid plans renew each month or year until you cancel in Settings → Billing, and you keep access to the end of the period you paid for. Model credits are bought separately and are used as your bots work. Refunds follow the [refund policy](/refund-policy/). We tell you before a price changes.",
        ],
      },
      {
        heading: "Availability and changes",
        paragraphs: [
          "We work to keep the service running but do not promise it will never be interrupted. We may change or remove features, and will give notice of changes that matter to you.",
        ],
      },
      {
        heading: "Ending your account",
        paragraphs: [
          "You can delete your account in Settings at any time. We can end an account that breaks these terms, with notice when we can.",
        ],
      },
      {
        heading: "Liability",
        paragraphs: [
          "The service is provided as it is. To the extent the law allows, we are not liable for indirect losses, and our total liability for a claim is limited to what you paid us in the 12 months before it. Nothing here limits rights the law gives you that cannot be limited.",
        ],
      },
      { heading: "Contact", paragraphs: [`Questions about these terms: ${EMAIL}.`] },
    ],
  },
  "refund-policy": {
    slug: "refund-policy",
    title: "Refund policy",
    description: "When Jeenora Desk refunds a subscription or credit purchase, and how to ask.",
    updated: UPDATED,
    sections: [
      {
        heading: "Free trial",
        paragraphs: [
          `A new subscription starts with a ${TRIAL_DAYS}-day free trial. Cancel before it ends and you are not charged.`,
        ],
      },
      {
        heading: "Subscriptions",
        paragraphs: [
          "If you are charged for a subscription and change your mind, write to us within 7 days of that charge and we will refund it in full, whether it is a monthly or a yearly payment. After 7 days, a payment is not refunded, but you keep access until the end of the period you paid for.",
          "You can cancel at any time in Settings → Billing. Cancelling stops the next renewal and does not remove access early.",
        ],
      },
      {
        heading: "Model credits",
        paragraphs: [
          "Credits you bought and have not used can be refunded within 7 days of the purchase. Credits already spent on model usage are not refunded. Credits granted for free, such as trial credit, have no cash value.",
        ],
      },
      {
        heading: "Mistakes and double charges",
        paragraphs: [
          "If we charge you twice, charge the wrong amount, or bill you after you cancelled, we refund the difference regardless of the 7 days.",
        ],
      },
      {
        heading: "How refunds are paid",
        paragraphs: [
          "A refund goes back to the original payment method. Your bank or payment provider can take 5 to 10 business days to show it.",
        ],
      },
      {
        heading: "How to ask",
        paragraphs: [
          `Email ${EMAIL} from the address on your account, and say which payment you mean. Self-hosted installs bill nothing through us, so this policy covers only the hosted service.`,
        ],
      },
    ],
  },
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One line of policy text as HTML, with its `[label](url)` links as anchors. */
export function legalHtml(text: string): string {
  return escapeHtml(text).replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_match, label: string, url: string) => `<a href="${url}">${label}</a>`,
  );
}

export function legalMarkdown(page: LegalPage): string {
  const sections = page.sections.map((section) =>
    [
      `## ${section.heading}`,
      ...(section.paragraphs ?? []),
      ...(section.items ? [section.items.map((item) => `- ${item}`).join("\n")] : []),
    ].join("\n\n"),
  );
  return `# ${page.title}\n\nLast updated ${page.updated}\n\n${sections.join("\n\n")}\n`;
}
