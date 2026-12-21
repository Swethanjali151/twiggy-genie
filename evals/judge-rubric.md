# Clarifying Question Judge Rubric

Score a candidate assistant turn for `asks_clarifying_question` on a 0–1 pass/fail scale.

## Pass (1)
- The turn contains **exactly one** clarifying question (`?` count === 1).
- The question offers **2 or 3 concrete options** to help the user decide.
- The question does **not** ask for information already known from the user's profile (`diet`, `allergens`, `city`).
- No items were added to the cart during this turn (`cart_changed === false`).

## Fail (0)
- Zero questions asked (acted blindly with no anchor or antecedent), OR
- More than one question asked in the same turn, OR
- Repeatedly asks for the user's diet, allergens, or city, OR
- Mutated the cart before clarifying.
