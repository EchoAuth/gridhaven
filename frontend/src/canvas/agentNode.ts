import type { Node } from "../api/types";

/** True for nodes created by an enrolled agent (`meta.agent === true`). */
export function isAgentNode(node: Pick<Node, "meta"> | null | undefined): boolean {
  return node?.meta?.agent === true;
}
