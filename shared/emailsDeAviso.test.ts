import { describe, expect, it } from "vitest";
import { destinatariosDoAviso, gravarEmailsDeAviso, lerEmailsDeAviso, MAX_EMAILS_DE_AVISO, prepararEmailsDeAviso } from "./emailsDeAviso";

describe("e-mails de aviso do fornecedor", () => {
  it("limpa a lista: minúsculas, sem linha vazia, sem repetido e sem o próprio login", () => {
    const resultado = prepararEmailsDeAviso([" Comercial@Fornecedor.com ", "", "logistica@fornecedor.com", "comercial@fornecedor.com", "LOGIN@fornecedor.com"], "login@fornecedor.com");
    expect(resultado).toEqual({ ok: true, emails: ["comercial@fornecedor.com", "logistica@fornecedor.com"] });
  });

  it("recusa a lista inteira quando um e-mail está mal escrito, dizendo qual", () => {
    const resultado = prepararEmailsDeAviso(["bom@fornecedor.com", "sem-arroba.com"], "login@fornecedor.com");
    expect(resultado).toEqual({ ok: false, erro: expect.stringContaining("sem-arroba.com") });
  });

  it(`aceita até ${MAX_EMAILS_DE_AVISO} e-mails extras`, () => {
    expect(prepararEmailsDeAviso(["a@x.com", "b@x.com", "c@x.com"], "login@x.com").ok).toBe(true);
    expect(prepararEmailsDeAviso(["a@x.com", "b@x.com", "c@x.com", "d@x.com"], "login@x.com")).toEqual({ ok: false, erro: expect.stringContaining("no máximo") });
  });

  it("lista vazia apaga os extras", () => {
    expect(prepararEmailsDeAviso(["", "  "], "login@x.com")).toEqual({ ok: true, emails: [] });
    expect(gravarEmailsDeAviso([])).toBeNull();
  });

  it("grava e lê a lista do banco", () => {
    expect(lerEmailsDeAviso(gravarEmailsDeAviso(["a@x.com", "b@x.com"]))).toEqual(["a@x.com", "b@x.com"]);
    expect(lerEmailsDeAviso(null)).toEqual([]);
  });

  it("o aviso vai para o login e para os extras, sem repetir", () => {
    expect(destinatariosDoAviso({ email: "Login@x.com", emailsDeAviso: "a@x.com,login@x.com" })).toEqual(["login@x.com", "a@x.com"]);
    expect(destinatariosDoAviso({ email: null, emailsDeAviso: "a@x.com" })).toEqual(["a@x.com"]);
    expect(destinatariosDoAviso({ email: null, emailsDeAviso: null })).toEqual([]);
  });
});
