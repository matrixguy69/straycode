/** Whether text inside this element is selected right now. */
export function selecting(el: HTMLElement): boolean {
  const chosen = getSelection();
  return (
    !!chosen &&
    !chosen.isCollapsed &&
    (el.contains(chosen.anchorNode) || el.contains(chosen.focusNode))
  );
}
