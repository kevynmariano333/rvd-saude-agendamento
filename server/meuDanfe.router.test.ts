import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";

// O DANFE da nota sai do XML que ela já trouxe para o RVDlog+, pela conversão
// do Meu Danfe, que é grátis. Nada é buscado na Receita.

const mocks = vi.hoisted(() => ({
  getAppointmentById: vi.fn(),
  storageLerTexto: vi.fn(),
  registrarAvisoDoSistema: vi.fn(),
  chaveJaBuscadaNoDia: vi.fn(),
  buscasPelaChaveNoDia: vi.fn(),
  registrarBuscaPelaChave: vi.fn(),
}));

vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return {
    ...actual,
    getAppointmentById: mocks.getAppointmentById,
    registrarAvisoDoSistema: mocks.registrarAvisoDoSistema,
    chaveJaBuscadaNoDia: mocks.chaveJaBuscadaNoDia,
    buscasPelaChaveNoDia: mocks.buscasPelaChaveNoDia,
    registrarBuscaPelaChave: mocks.registrarBuscaPelaChave,
  };
});
vi.mock("./storage", async importOriginal => {
  const actual = await importOriginal<typeof import("./storage")>();
  return { ...actual, storageLerTexto: mocks.storageLerTexto };
});

const { appRouter } = await import("./routers");
const { esquecerChamadasRecentes } = await import("./meuDanfe");

const HOSPITAL = "06033403000113";
const XML = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe35261104689134000201550010000182921203700237"><ide><nNF>18292</nNF></ide></infNFe></NFe></nfeProc>`;

function usuario(role: User["role"]): User {
  const agora = new Date();
  return { id: 1, openId: `t-${role}`, name: "Teste", email: `${role}@x.com`, loginMethod: "test", passwordHash: null, role, companyCnpj: null, empresasOperadas: null, accessStatus: "approved", createdAt: agora, updatedAt: agora, lastSignedIn: agora } as unknown as User;
}
const como = (user: User) => appRouter.createCaller({ user, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn(), cookie: vi.fn() } } as never);

describe("DANFE da nota pelo Meu Danfe", () => {
  const fetchFalso = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MEUDANFE_API_KEY = "chave-de-teste";
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 50, status: "received", source: "manual_xml", invoiceNumber: "18292", recipientCnpj: HOSPITAL, xmlStorageKey: "xml/7.xml" });
    mocks.storageLerTexto.mockResolvedValue(XML);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MEUDANFE_API_KEY;
  });

  it("gera o DANFE pela conversão, com o XML guardado da nota", async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ name: "NFE.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }), { status: 200 }));
    const resposta = await como(usuario("operator")).meuDanfe.danfeDaNota({ appointmentId: 7 });
    expect(resposta).toMatchObject({ numero: "18292", pdf: { data: "JVBERi0=" } });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0][0]).toBe("https://api.meudanfe.com.br/v2/fd/convert/xml-to-da");
    expect(fetchFalso.mock.calls[0][1].body).toBe(XML);
  });

  it("nota de serviço não tem DANFE", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 8, supplierId: 50, status: "received", source: "servico", invoiceNumber: "1", recipientCnpj: HOSPITAL, xmlStorageKey: "servico/8.pdf" });
    await expect(como(usuario("admin")).meuDanfe.danfeDaNota({ appointmentId: 8 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("nota sem XML guardado avisa e não chama o Meu Danfe", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 9, supplierId: 50, status: "received", source: "portal", invoiceNumber: "2", recipientCnpj: HOSPITAL, xmlStorageKey: null });
    await expect(como(usuario("admin")).meuDanfe.danfeDaNota({ appointmentId: 9 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("o fornecedor baixa o DANFE da própria nota", async () => {
    fetchFalso.mockResolvedValue(new Response(JSON.stringify({ name: "NFE.pdf", type: "NFE", format: "BASE64", data: "JVBERi0=" }), { status: 200 }));
    const dono = { ...usuario("supplier"), id: 50 } as User;
    await expect(como(dono).meuDanfe.danfeDaNota({ appointmentId: 7 })).resolves.toMatchObject({ pdf: { data: "JVBERi0=" } });
  });

  it("quem não enxerga a nota não baixa o DANFE dela", async () => {
    const outroFornecedor = { ...usuario("supplier"), id: 99 } as User;
    await expect(como(outroFornecedor).meuDanfe.danfeDaNota({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(como(usuario("portaria")).meuDanfe.danfeDaNota({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe("XML pela chave, no recebimento sem agendamento", () => {
  const CHAVE = "35261104689134000201550010000182921203700237";
  const fetchFalso = vi.fn();
  const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.chaveJaBuscadaNoDia.mockResolvedValue(false);
    mocks.buscasPelaChaveNoDia.mockResolvedValue(0);
    process.env.MEUDANFE_API_KEY = "chave-de-teste";
    esquecerChamadasRecentes();
    fetchFalso.mockReset();
    vi.stubGlobal("fetch", fetchFalso);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MEUDANFE_API_KEY;
  });

  it("achou: busca pela chave e devolve o XML para a tela", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      fetchFalso.mockResolvedValueOnce(json(200, { value: CHAVE, type: "NFE", status: "OK", statusMessage: "Ok" }));
      fetchFalso.mockResolvedValueOnce(json(200, { name: "NFE.xml", type: "NFE", format: "XML", data: XML }));
      const pedido = como(usuario("operator")).meuDanfe.xmlPelaChave({ chave: ` ${CHAVE.slice(0, 22)} ${CHAVE.slice(22)} ` });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await pedido).toEqual({ status: "OK", chave: CHAVE, xml: XML });
      expect(fetchFalso.mock.calls[0][0]).toBe(`https://api.meudanfe.com.br/v2/fd/add/${CHAVE}`);
      expect(fetchFalso.mock.calls[0][1].method).toBe("PUT");
      expect(fetchFalso.mock.calls[1][0]).toBe(`https://api.meudanfe.com.br/v2/fd/get/xml/${CHAVE}`);
      expect(mocks.registrarAvisoDoSistema).toHaveBeenCalledWith("meu-danfe-busca", expect.stringContaining("encontrada"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("ainda na fila da Receita: pede para a tela perguntar de novo", async () => {
    fetchFalso.mockResolvedValueOnce(json(200, { value: CHAVE, type: "NFE", status: "WAITING", statusMessage: "Na fila" }));
    expect(await como(usuario("admin")).meuDanfe.xmlPelaChave({ chave: CHAVE })).toEqual({ status: "AGUARDANDO" });
  });

  it("sem saldo: a tela diz só que está indisponível, e o motivo fica no registro", async () => {
    fetchFalso.mockResolvedValueOnce(json(402, {}));
    const erro = await como(usuario("operator")).meuDanfe.xmlPelaChave({ chave: CHAVE }).catch(e => e as Error);
    expect(erro).toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((erro as Error).message).toMatch(/indisponível/);
    expect((erro as Error).message).not.toMatch(/saldo|R\$|pago|cr[eé]dito/i);
    expect(mocks.registrarAvisoDoSistema).toHaveBeenCalledWith("meu-danfe-busca", expect.stringContaining("saldo insuficiente"));
  });

  it("chave incompleta é recusada antes de chamar a API", async () => {
    await expect(como(usuario("operator")).meuDanfe.xmlPelaChave({ chave: "123" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("só quem registra recebimento busca pela chave", async () => {
    await expect(como(usuario("supplier")).meuDanfe.xmlPelaChave({ chave: CHAVE })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(como(usuario("portaria")).meuDanfe.xmlPelaChave({ chave: CHAVE })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("depois de 5 notas no dia, o operador não busca outra chave", async () => {
    mocks.buscasPelaChaveNoDia.mockResolvedValue(5);
    const erro = await como(usuario("operator")).meuDanfe.xmlPelaChave({ chave: CHAVE }).catch(e => e as Error);
    expect(erro).toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect((erro as Error).message).toMatch(/limite de 5 buscas/);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(mocks.registrarBuscaPelaChave).not.toHaveBeenCalled();
  });

  it("a mesma chave já buscada hoje não conta de novo no limite", async () => {
    mocks.buscasPelaChaveNoDia.mockResolvedValue(5);
    mocks.chaveJaBuscadaNoDia.mockResolvedValue(true);
    fetchFalso.mockResolvedValueOnce(json(200, { value: CHAVE, type: "NFE", status: "WAITING", statusMessage: "Na fila" }));
    expect(await como(usuario("operator")).meuDanfe.xmlPelaChave({ chave: CHAVE })).toEqual({ status: "AGUARDANDO" });
  });

  it("o administrador busca sem limite, e a busca fica anotada no dia", async () => {
    mocks.buscasPelaChaveNoDia.mockResolvedValue(50);
    fetchFalso.mockResolvedValueOnce(json(200, { value: CHAVE, type: "NFE", status: "WAITING", statusMessage: "Na fila" }));
    expect(await como(usuario("admin")).meuDanfe.xmlPelaChave({ chave: CHAVE })).toEqual({ status: "AGUARDANDO" });
    expect(mocks.registrarBuscaPelaChave).toHaveBeenCalledWith({ chave: CHAVE, dia: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), userId: 1 });
  });
});
