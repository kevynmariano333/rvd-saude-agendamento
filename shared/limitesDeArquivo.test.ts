import { describe, expect, it } from "vitest";
import { base64Maximo, cabeNoLimite, PDF_DA_NOTA_DE_SERVICO_MB } from "./limitesDeArquivo";

describe("limites de arquivo", () => {
  it("o base64 de um arquivo no limite cabe no limite do servidor", () => {
    const bytes = PDF_DA_NOTA_DE_SERVICO_MB * 1024 * 1024;
    const base64 = Buffer.alloc(bytes).toString("base64");
    expect(base64.length).toBeLessThanOrEqual(base64Maximo(PDF_DA_NOTA_DE_SERVICO_MB));
    expect(cabeNoLimite(bytes, PDF_DA_NOTA_DE_SERVICO_MB)).toBe(true);
    expect(cabeNoLimite(bytes + 1, PDF_DA_NOTA_DE_SERVICO_MB)).toBe(false);
  });

  it("um PDF de 10 MB, que antes era recusado, agora passa", () => {
    expect(Buffer.alloc(10 * 1024 * 1024).toString("base64").length).toBeLessThanOrEqual(base64Maximo(PDF_DA_NOTA_DE_SERVICO_MB));
  });
});
