import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";

// Correção de e-mail pelo administrador. O e-mail é o login: a regra que
// importa é não deixar dois usuários no mesmo endereço e não mexer na conta de
// outro administrador.

const mocks = vi.hoisted(() => ({
  getUserById: vi.fn(),
  getUserByEmail: vi.fn(),
  setUserEmail: vi.fn(),
  setUserEmailsDeAviso: vi.fn(),
  setUltimaNovidadeVista: vi.fn(),
  registrarAvisoDoSistema: vi.fn(),
}));

vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return { ...actual, ...mocks };
});

const { appRouter } = await import("./routers");

function usuario(role: User["role"], id = 1): User {
  const now = new Date();
  return { id, openId: `t-${role}-${id}`, name: "Teste", email: `${role}${id}@x.com`, loginMethod: "test", passwordHash: null, role, companyCnpj: null, empresasOperadas: null, accessStatus: "approved", situacao: "disponivel", createdAt: now, updatedAt: now, lastSignedIn: now } as unknown as User;
}

function como(user: User) {
  return appRouter.createCaller({
    user,
    req: { protocol: "https", headers: {} },
    res: { clearCookie: vi.fn(), cookie: vi.fn() },
  } as never);
}

const fornecedor = { id: 50, role: "supplier", name: "Fornecedor X", email: "errado@fornecedor.com", accessStatus: "approved" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUserById.mockResolvedValue(fornecedor);
  mocks.getUserByEmail.mockResolvedValue(undefined);
});

describe("staff.alterarEmail", () => {
  it("troca o e-mail da conta, em minúsculas, e registra quem fez", async () => {
    await como(usuario("admin", 1)).staff.alterarEmail({ userId: 50, email: "  Certo@Fornecedor.com " });
    expect(mocks.setUserEmail).toHaveBeenCalledWith({ userId: 50, email: "certo@fornecedor.com" });
    expect(mocks.registrarAvisoDoSistema).toHaveBeenCalledWith("email-alterado", expect.stringContaining("alterado pelo usuário 1"));
  });

  it("recusa um e-mail que já é de outra conta", async () => {
    mocks.getUserByEmail.mockResolvedValue({ id: 77, email: "certo@fornecedor.com" });
    await expect(como(usuario("admin", 1)).staff.alterarEmail({ userId: 50, email: "certo@fornecedor.com" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mocks.setUserEmail).not.toHaveBeenCalled();
  });

  it("não mexe na conta de outro administrador", async () => {
    mocks.getUserById.mockResolvedValue({ ...fornecedor, id: 9, role: "admin" });
    await expect(como(usuario("admin", 1)).staff.alterarEmail({ userId: 9, email: "novo@x.com" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.setUserEmail).not.toHaveBeenCalled();
  });

  it("aceita o mesmo e-mail sem gravar de novo", async () => {
    await como(usuario("admin", 1)).staff.alterarEmail({ userId: 50, email: "ERRADO@fornecedor.com" });
    expect(mocks.setUserEmail).not.toHaveBeenCalled();
  });

  it("recusa um e-mail que não é e-mail", async () => {
    await expect(como(usuario("admin", 1)).staff.alterarEmail({ userId: 50, email: "isso não é um e-mail" })).rejects.toThrow();
    expect(mocks.setUserEmail).not.toHaveBeenCalled();
  });

  it("só o administrador altera o e-mail", async () => {
    await expect(como(usuario("operator", 2)).staff.alterarEmail({ userId: 50, email: "novo@x.com" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.setUserEmail).not.toHaveBeenCalled();
  });
});

describe("e-mails de aviso", () => {
  it("o fornecedor grava os próprios e-mails extras, limpos", async () => {
    const eu = { ...usuario("supplier", 50), email: "login@fornecedor.com" } as User;
    const resposta = await como(eu).auth.salvarEmailsDeAviso({ emails: [" Comercial@Fornecedor.com ", "login@fornecedor.com", ""] });
    expect(resposta.extras).toEqual(["comercial@fornecedor.com"]);
    expect(mocks.setUserEmailsDeAviso).toHaveBeenCalledWith({ userId: 50, emailsDeAviso: "comercial@fornecedor.com" });
  });

  it("recusa e-mail mal escrito e não grava nada", async () => {
    const eu = { ...usuario("supplier", 50), email: "login@fornecedor.com" } as User;
    await expect(como(eu).auth.salvarEmailsDeAviso({ emails: ["sem-arroba"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.setUserEmailsDeAviso).not.toHaveBeenCalled();
  });

  it("quem não é fornecedor não grava e-mails de aviso na própria conta", async () => {
    await expect(como(usuario("operator", 2)).auth.salvarEmailsDeAviso({ emails: ["a@x.com"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.setUserEmailsDeAviso).not.toHaveBeenCalled();
  });

  it("o administrador grava os e-mails de aviso de um fornecedor", async () => {
    const resposta = await como(usuario("admin", 1)).staff.emailsDeAviso({ userId: 50, emails: ["a@x.com", "b@x.com"] });
    expect(resposta.extras).toEqual(["a@x.com", "b@x.com"]);
    expect(mocks.setUserEmailsDeAviso).toHaveBeenCalledWith({ userId: 50, emailsDeAviso: "a@x.com,b@x.com" });
  });

  it("o administrador não põe e-mails de aviso em conta que não é de fornecedor", async () => {
    mocks.getUserById.mockResolvedValue({ ...fornecedor, role: "operator" });
    await expect(como(usuario("admin", 1)).staff.emailsDeAviso({ userId: 50, emails: ["a@x.com"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.setUserEmailsDeAviso).not.toHaveBeenCalled();
  });

  it("só o administrador usa a porta do administrador", async () => {
    await expect(como(usuario("operator", 2)).staff.emailsDeAviso({ userId: 50, emails: ["a@x.com"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("novidades", () => {
  it("o fornecedor vê as novidades dele e, ao fechar, elas ficam marcadas como vistas", async () => {
    const eu = { ...usuario("supplier", 50), ultimaNovidadeVista: null } as unknown as User;
    const lista = await como(eu).auth.novidades();
    expect(lista.every(novidade => novidade.perfis.includes("supplier"))).toBe(true);
    await como(eu).auth.marcarNovidadesVistas();
    expect(mocks.setUltimaNovidadeVista).toHaveBeenCalledWith({ userId: 50, novidadeId: expect.any(String) });
  });

  it("quem já viu a última novidade não vê a janela de novo", async () => {
    const { ultimaNovidade } = await import("../shared/novidades");
    const eu = { ...usuario("operator", 2), ultimaNovidadeVista: ultimaNovidade() } as unknown as User;
    expect(await como(eu).auth.novidades()).toEqual([]);
  });
});
