/** What kind of time it is, as Current focus's little icon spells it in a 2x2 grid of letters. */
const KIND_LETTERS = { meeting: "MEET", task: "TASK", break: "REST", dead: "FREE" } as const;

export function FocusKind({ kind }: { kind: keyof typeof KIND_LETTERS }) {
  return (
    <span className={`focus-kind ${kind}`} aria-hidden>
      {[...KIND_LETTERS[kind]].map((letter, i) => (
        <span key={i}>{letter}</span>
      ))}
    </span>
  );
}
