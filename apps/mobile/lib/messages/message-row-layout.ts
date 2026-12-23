import { isApprovalAskBlock, isSecretAskBlock } from "@rakazo/core";
import type { MobileMessage } from "../api/mobile-types";
import { isCenteredAgentEvent, THREAD_COLUMN_GUTTER } from "./message-presentation";

const COLUMN_PADDING = THREAD_COLUMN_GUTTER * 2;

/** Sizes a message's column: wide asks and centered events fill it. */
export function messageRowLayout(
  blocks: MobileMessage["blocks"],
  {
    columnWidth,
  }: {
    columnWidth: number;
  },
) {
  const wideAsk = blocks.some(isSecretAskBlock);
  const centered = isCenteredAgentEvent(blocks);
  const full = wideAsk || centered;
  const fillsBubble = blocks.some(
    (block) =>
      block.kind === "app_connect" ||
      block.kind === "feedback_receipt" ||
      block.kind === "mcp_approval" ||
      block.kind === "tool_question" ||
      block.kind === "app" ||
      block.kind === "page" ||
      block.kind === "phone_call" ||
      block.kind === "products" ||
      // An answered question still shows its options, so it keeps the card width too.
      (block.kind === "ask" &&
        Boolean(block.actions?.length) &&
        !isApprovalAskBlock(block) &&
        !block.instructionUpdate &&
        !block.settingsUpdate),
  );
  return {
    width: full ? "100%" : fillsBubble ? "90%" : undefined,
    maxWidth: full ? "100%" : "90%",
    // A centered event is one line, so its menu host spans the column instead of the text.
    menuFullWidth: wideAsk || fillsBubble || centered,
    menuMaxWidth: wideAsk
      ? columnWidth - COLUMN_PADDING
      : centered
        ? columnWidth - COLUMN_PADDING
        : (columnWidth - COLUMN_PADDING) * 0.9,
  } as const;
}
