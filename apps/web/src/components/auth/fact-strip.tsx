/** Three short facts side by side, as on a public profile. */
export function FactStrip({ facts }: { facts: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-3 gap-4 border-t border-line pt-5">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[13px] text-muted">{label}</dt>
          <dd className="mt-0.5 text-[15px] font-medium text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
