import { describe, expect, it } from "vitest";
import type { AgreementDetail } from "./queries";
import { namesOnFile } from "./reading";

describe("the names a check leaves alone", () => {
  it("are the client's, the matter's and the signers', however long, and each value that isn't a sentence", () => {
    const matter = "In re Estate of Margaret Ellen Whitfeld-Carrington; Carrington v. Harbor Trust Company of Maine";
    const scope = "Advice on the lease of the north dock, its renewal, and the notices that go with it, until it is signed.";
    const names = namesOnFile({ client_name: "Whitfeld Trust", matter_title: matter, recipients: [{ name: "Jordan Pike" }], variables: { "Client.Company": "Whitfeld & Co.", "Matter.Scope": scope, "Client.Email": "" } } as unknown as AgreementDetail);
    expect(names).toEqual(["Whitfeld Trust", matter, "Jordan Pike", "Whitfeld & Co."]);
  });
});
