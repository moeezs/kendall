import { expect, it } from "vitest";
import { renderPdf } from "./exportDocument";

const draft = (text: string) => ({ title: "Dune", sections: [{ heading: "Plot", text }] });

it("draws the special hyphens and spaces AI models use, but not other scripts", () => {
  expect(renderPdf(draft("A well\u2011known\u202fstory\u2009of\u200b sand")).byteLength).toBeGreaterThan(0);
  expect(() => renderPdf(draft("砂の惑星"))).toThrow("Use Export Word");
});
