import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";

// Correção de e-mail pelo administrador. O e-mail é o login: a regra que
// importa é não deixar dois usuários no mesmo endereço e não mexer na conta de
// outro administrador.

const mocks = vi.hoisted(() => ({
  getUserById: vi.fn(),
  getUserByEmail: vi.fn(),
  setUserEmail: vi.fn(),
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
