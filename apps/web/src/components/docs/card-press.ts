import type { MouseEvent } from "react";

/**
 * A press on one of a comment or suggestion card's buttons leaves the keyboard where it was, as Safari always does.
 * Focused, the button would make its card active at the press: the active card opens and the one before closes, the
 * cards move, and the release lands on another card, so the button's click never comes (Accept on a suggestion card
 * under an open comment, on a phone). The keyboard coming into a card still makes it active, and so does a click.
 */
export function holdFocusOnButtons(event: MouseEvent<HTMLElement>): void {
  const button = (event.target as Element).closest("button");
  if (button && button !== event.currentTarget && event.currentTarget.contains(button))
    event.preventDefault();
}
