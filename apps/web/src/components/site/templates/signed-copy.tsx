/** The end of a document once both sides have signed it in Spector. The people are samples. */
export function SignedCopy({ name = "Mutual nondisclosure agreement" }: { name?: string }) {
  return (
    <div className="tpl-signed" role="img" aria-label={`Sample: ${name}, the last page, signed by both sides`}>
      <p aria-hidden="true">The parties have signed this agreement on the dates beside their names.</p>
      <div aria-hidden="true">
        <b>Northbeam Labs, Inc.</b>
        <span className="font-signature-formal">Maya Lindqvist</span>
        <small>Maya Lindqvist, chief executive. January 15, 2027</small>
      </div>
      <div aria-hidden="true">
        <b>Ortega Veterinary Group, LLC</b>
        <span className="font-signature">Samuel Ortega</span>
        <small>Samuel Ortega, manager. January 16, 2027</small>
      </div>
    </div>
  );
}
