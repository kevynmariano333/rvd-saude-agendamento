import { describe, expect, it } from "vitest";
import { buildDashboardMetrics, siglaDaUnidade } from "./dashboardMetrics";

describe("buildDashboardMetrics", () => {
  it("agrupa recebimentos, fornecedores e espera usando o período selecionado", () => {
    const metrics = buildDashboardMetrics([
      { status: "pending", createdAt: new Date("2026-08-10T09:00:00"), scheduledFor: null, receivedAt: null, supplierName: "Clínica Alfa", invoiceSupplierName: null, invoiceTotalCents: 15000 },
      { status: "pending", createdAt: new Date("2026-08-10T10:30:00"), scheduledFor: null, receivedAt: null, supplierName: "Clínica Beta", invoiceSupplierName: null, invoiceTotalCents: 5000 },
      { status: "scheduled", createdAt: new Date("2026-08-01T09:00:00"), scheduledFor: new Date("2026-08-15T09:00:00"), receivedAt: null, supplierName: "Clínica Alfa", invoiceSupplierName: null, invoiceTotalCents: 21000 },
      { status: "received", createdAt: new Date("2026-08-02T09:00:00"), scheduledFor: new Date("2026-08-12T09:00:00"), receivedAt: new Date("2026-08-12T11:00:00"), supplierName: "Clínica Alfa", invoiceSupplierName: null, invoiceTotalCents: 30000 },
      { status: "completed", createdAt: new Date("2026-08-03T09:00:00"), scheduledFor: new Date("2026-08-13T09:00:00"), receivedAt: new Date("2026-08-12T15:00:00"), supplierName: null, invoiceSupplierName: "Distribuidora Beta", invoiceTotalCents: 12500 },
      { status: "received", createdAt: new Date("2026-07-30T09:00:00"), scheduledFor: new Date("2026-07-31T09:00:00"), receivedAt: new Date("2026-07-31T11:00:00"), supplierName: "Clínica Alfa", invoiceSupplierName: null, invoiceTotalCents: 9900 },
    ], { month: 8, year: 2026, now: new Date("2026-08-10T11:30:00") });

    expect(metrics.pendingCount).toBe(2);
    expect(metrics.scheduledCount).toBe(1);
    expect(metrics.receivedCount).toBe(2);
    expect(metrics.pendingTotalCents).toBe(20000);
    expect(metrics.scheduledTotalCents).toBe(21000);
    expect(metrics.receivedTotalCents).toBe(42500);
    expect(metrics.dailyReceived[11]).toMatchObject({ label: "12/08", total: 2 });
    expect(metrics.topSuppliers).toEqual([
      { name: "Clínica Alfa", notesReceived: 1 },
      { name: "Distribuidora Beta", notesReceived: 1 },
    ]);
    expect(metrics.averageWaitMinutes).toBe(105);
    expect(metrics.pendingBasis).toBe(2);
  });

  const agosto = [
    { status: "received" as const, createdAt: new Date("2026-08-02T09:00:00"), scheduledFor: new Date("2026-08-12T09:00:00"), receivedAt: new Date("2026-08-12T11:00:00"), supplierName: "Clínica Alfa", invoiceSupplierName: null, invoiceTotalCents: 30000 },
    { status: "received" as const, createdAt: new Date("2026-08-03T09:00:00"), scheduledFor: new Date("2026-08-13T09:00:00"), receivedAt: new Date("2026-08-13T15:00:00"), supplierName: "Clínica Beta", invoiceSupplierName: null, invoiceTotalCents: 12500 },
    { status: "scheduled" as const, createdAt: new Date("2026-08-01T09:00:00"), scheduledFor: new Date("2026-08-12T09:00:00"), receivedAt: null, supplierName: "Clínica Alfa", invoiceSupplierName: null, invoiceTotalCents: 21000 },
    { status: "received" as const, createdAt: new Date("2026-09-01T09:00:00"), scheduledFor: new Date("2026-09-04T09:00:00"), receivedAt: new Date("2026-09-04T11:00:00"), supplierName: "Clínica Gama", invoiceSupplierName: null, invoiceTotalCents: 9900 },
  ];

  it("recorta os números num dia do mês", () => {
    const metrics = buildDashboardMetrics(agosto, { month: 8, year: 2026, day: 12 });

    expect(metrics.period).toMatchObject({ month: 8, year: 2026, day: 12 });
    expect(metrics.receivedCount).toBe(1);
    expect(metrics.receivedTotalCents).toBe(30000);
    expect(metrics.scheduledCount).toBe(1);
    expect(metrics.topSuppliers).toEqual([{ name: "Clínica Alfa", notesReceived: 1 }]);
  });

  // O gráfico é a forma do mês: recortar um dia deixaria uma barra sozinha, e
  // aí não dá para situar o dia dentro do mês.
  it("mantém o gráfico por dia no mês inteiro mesmo com um dia escolhido", () => {
    const metrics = buildDashboardMetrics(agosto, { month: 8, year: 2026, day: 12 });

    expect(metrics.dailyReceived[11]).toMatchObject({ label: "12/08", total: 1 });
    expect(metrics.dailyReceived[12]).toMatchObject({ label: "13/08", total: 1 });
  });

  // Um 31 herdado de um mês de 31 dias não pode zerar o painel em setembro.
  it("ignora um dia que não existe no mês e volta ao mês inteiro", () => {
    const metrics = buildDashboardMetrics(agosto, { month: 9, year: 2026, day: 31 });

    expect(metrics.period.day).toBeNull();
    expect(metrics.receivedCount).toBe(1);
  });

  it("conta as notas por mês no ano inteiro", () => {
    const metrics = buildDashboardMetrics(agosto, { month: 8, year: 2026 });

    expect(metrics.monthlyReceived).toHaveLength(12);
    expect(metrics.monthlyReceived[7]).toMatchObject({ month: 8, label: "Ago", total: 2 });
    expect(metrics.monthlyReceived[8]).toMatchObject({ month: 9, label: "Set", total: 1 });
    expect(metrics.monthlyReceived[0]!.total).toBe(0);
  });

  it("não deixa outro ano entrar na contagem por mês", () => {
    const metrics = buildDashboardMetrics(agosto, { month: 8, year: 2025 });

    expect(metrics.monthlyReceived.every(item => item.total === 0)).toBe(true);
  });
});

const HSH = "06033403000113";
const MSH = "43293604002120";

const recebida = (dia: number, recipientCnpj: string | null, volumes: number | null) => ({
  status: "received" as const,
  createdAt: new Date(`2026-08-0${dia}T09:00:00`),
  scheduledFor: new Date(`2026-08-1${dia}T09:00:00`),
  receivedAt: new Date(`2026-08-1${dia}T11:00:00`),
  supplierName: "Fornecedor",
  invoiceSupplierName: null,
  invoiceTotalCents: 1000,
  recipientCnpj,
  invoiceVolumeCount: volumes,
});

describe("a divisão por unidade e os volumes", () => {
  it("separa a barra do dia entre HSH e MSH", () => {
    const metrics = buildDashboardMetrics(
      [recebida(2, HSH, 10), recebida(2, MSH, 4), recebida(2, HSH, 6)],
      { month: 8, year: 2026, now: new Date("2026-08-20T10:00:00") },
    );
    expect(metrics.dailyReceived[11]).toMatchObject({ label: "12/08", total: 3, HSH: 2, MSH: 1, volumes: 20 });
  });

  it("a nota sem destinatário reconhecido não some da contagem", () => {
    // Somem do gráfico e o total do dia deixa de bater com o número de notas
    // recebidas — que é o pior jeito de um painel mentir.
    const metrics = buildDashboardMetrics(
      [recebida(2, HSH, 1), recebida(2, null, 2)],
      { month: 8, year: 2026, now: new Date("2026-08-20T10:00:00") },
    );
    const barra = metrics.dailyReceived[11]!;
    expect(barra.total).toBe(2);
    expect(barra.HSH).toBe(1);
    expect(barra.Outros).toBe(1);
    expect(Number(barra.HSH) + Number(barra.MSH) + Number(barra.Outros)).toBe(barra.total);
  });

  it("soma os volumes do período, e nota sem volume informado conta como zero", () => {
    const metrics = buildDashboardMetrics(
      [recebida(2, HSH, 12), recebida(2, MSH, null)],
      { month: 8, year: 2026, now: new Date("2026-08-20T10:00:00"), empresas: ["amil"] },
    );
    expect(metrics.receivedVolumes).toBe(12);
    expect(metrics.receivedPorUnidade.map(({ sigla, notas, volumes }) => ({ sigla, notas, volumes }))).toEqual([
      { sigla: "HSH", notas: 1, volumes: 12 },
      { sigla: "MSH", notas: 1, volumes: 0 },
      { sigla: "Outros", notas: 0, volumes: 0 },
    ]);
  });

  describe("o painel de cada empresa", () => {
    const RVD = "39283469000110";
    const LLT = "45295469000133";
    const periodo = { month: 8, year: 2026, now: new Date("2026-08-20T10:00:00") } as const;
    const nota = (cnpj: string | null, fornecedor: string) => ({
      ...recebida(2, cnpj, 5),
      invoiceSupplierName: fornecedor,
    });
    const notas = [nota(HSH, "Cremer"), nota(RVD, "Fornecedor da RVD"), nota(LLT, "Fornecedor da LLT"), nota(null, "Acervo antigo")];

    it("o administrador vê as três empresas juntas", () => {
      const metrics = buildDashboardMetrics(notas, periodo);
      expect(metrics.receivedCount).toBe(4);
      expect(metrics.receivedPorUnidade.map(item => item.sigla)).toEqual(["HSH", "MSH", "RVD", "LLT", "Outros"]);
    });

    it("a Amil não vê nota nem fornecedor da RVD e da LLT", () => {
      // O corte vale para tudo que o painel conta: o ranking também sai desse
      // conjunto. Filtrar só o gráfico deixaria o nome de um fornecedor da LLT
      // na lista da Amil.
      const metrics = buildDashboardMetrics(notas, { ...periodo, empresas: ["amil"] });
      expect(metrics.receivedCount).toBe(2);
      const nomes = metrics.topSuppliers.map(item => item.name);
      expect(nomes).toContain("Cremer");
      expect(nomes).not.toContain("Fornecedor da RVD");
      expect(nomes).not.toContain("Fornecedor da LLT");
      expect(metrics.receivedPorUnidade.map(item => item.sigla)).toEqual(["HSH", "MSH", "Outros"]);
    });

    it("o acervo sem destinatário continua sendo da Amil", () => {
      // O portal nasceu só com a Amil: o que não se reconhece não pode sumir da
      // mesa dela.
      const metrics = buildDashboardMetrics(notas, { ...periodo, empresas: ["amil"] });
      expect(metrics.receivedPorUnidade.find(item => item.sigla === "Outros")?.notas).toBe(1);
    });

    it("a RVD vê só as notas da RVD, e sem a coluna Outros", () => {
      const metrics = buildDashboardMetrics(notas, { ...periodo, empresas: ["rvd"] });
      expect(metrics.receivedCount).toBe(1);
      expect(metrics.topSuppliers.map(item => item.name)).toEqual(["Fornecedor da RVD"]);
      expect(metrics.receivedPorUnidade.map(item => item.sigla)).toEqual(["RVD"]);
    });

    it("a LLT vê só as da LLT", () => {
      const metrics = buildDashboardMetrics(notas, { ...periodo, empresas: ["llt"] });
      expect(metrics.receivedCount).toBe(1);
      expect(metrics.topSuppliers.map(item => item.name)).toEqual(["Fornecedor da LLT"]);
    });
  });

  it("reconhece a unidade pelo CNPJ do destinatário", () => {
    expect(siglaDaUnidade(HSH)).toBe("HSH");
    expect(siglaDaUnidade(MSH)).toBe("MSH");
    expect(siglaDaUnidade(null)).toBe("Outros");
    expect(siglaDaUnidade("99999999999999")).toBe("Outros");
  });
});


describe("buildDashboardMetrics: comparação, situação e unidade", () => {
  const HSH = "06033403000113";
  const MSH = "43293604002120";
  const base = { supplierName: null, invoiceSupplierName: "Fornecedor", invoiceSupplierCnpj: "11111111000111", invoiceVolumeCount: 2 };
  const notas = [
    { ...base, status: "completed" as const, recipientCnpj: HSH, createdAt: new Date("2026-12-01T08:00:00"), scheduledFor: new Date("2026-12-03T09:00:00"), receivedAt: new Date("2026-12-03T10:00:00"), invoiceTotalCents: 1000 },
    { ...base, status: "received" as const, recipientCnpj: MSH, createdAt: new Date("2026-12-01T08:00:00"), scheduledFor: new Date("2026-12-04T09:00:00"), receivedAt: new Date("2026-12-07T10:00:00"), invoiceTotalCents: 2000 },
    { ...base, status: "rejected" as const, recipientCnpj: MSH, createdAt: new Date("2026-12-01T08:00:00"), scheduledFor: null, receivedAt: null, invoiceTotalCents: 500, updatedAt: new Date("2026-12-05T10:00:00") },
    { ...base, status: "completed" as const, recipientCnpj: HSH, createdAt: new Date("2026-11-01T08:00:00"), scheduledFor: new Date("2026-11-10T09:00:00"), receivedAt: new Date("2026-11-10T10:00:00"), invoiceTotalCents: 4000 },
    // Depois do dia 15 de novembro: fica fora do mesmo período.
    { ...base, status: "completed" as const, recipientCnpj: HSH, createdAt: new Date("2026-11-01T08:00:00"), scheduledFor: new Date("2026-11-20T09:00:00"), receivedAt: new Date("2026-11-20T10:00:00"), invoiceTotalCents: 9000 },
  ];
  const agora = new Date("2026-12-15T12:00:00");

  it("compara com o mesmo trecho do mês anterior e separa a situação das notas", () => {
    const metrics = buildDashboardMetrics(notas, { month: 12, year: 2026, now: agora });
    expect(metrics.anterior).toMatchObject({ notas: 1, valorCents: 4000, volumes: 2, combinadas: 1, noDia: 1 });
    expect(metrics.situacao).toEqual({ pendentes: 0, agendadas: 0, recebidas: 1, concluidas: 1, recusadas: 1 });
    expect(metrics.noDiaCombinado).toEqual({ combinadas: 2, noDia: 1 });
    expect(metrics.receivedPorUnidade.find(unidade => unidade.sigla === "HSH")).toMatchObject({ notas: 1, valorCents: 1000, notasAntes: 1, noDia: 1 });
  });

  it("recorta o painel inteiro numa unidade", () => {
    const metrics = buildDashboardMetrics(notas, { month: 12, year: 2026, now: agora, unidade: "MSH" });
    expect(metrics.unidade).toBe("MSH");
    expect(metrics.receivedCount).toBe(1);
    expect(metrics.situacao.recusadas).toBe(1);
    expect(metrics.anterior.notas).toBe(0);
    expect(metrics.receivedPorUnidade.map(unidade => unidade.sigla)).toEqual(["MSH"]);
  });

  it("ignora uma unidade que não é da empresa", () => {
    const metrics = buildDashboardMetrics(notas, { month: 12, year: 2026, now: agora, unidade: "XYZ" });
    expect(metrics.unidade).toBeNull();
    expect(metrics.receivedCount).toBe(2);
  });
});

describe("buildDashboardMetrics: o que cada um enxerga", () => {
  const nota = (cnpj: string) => ({ status: "completed" as const, recipientCnpj: cnpj, createdAt: new Date("2026-12-01T08:00:00"), scheduledFor: new Date("2026-12-03T09:00:00"), receivedAt: new Date("2026-12-03T10:00:00"), supplierName: null, invoiceSupplierName: "Fornecedor", invoiceSupplierCnpj: "11111111000111", invoiceTotalCents: 1000, invoiceVolumeCount: 1 });
  const notas = [nota("06033403000113"), nota("43293604002120"), nota("39283469000110"), nota("45295469000133")];
  const periodo = { month: 12, year: 2026, now: new Date("2026-12-15T12:00:00") };

  it("o administrador vê as três empresas e pode filtrar qualquer unidade", () => {
    const metrics = buildDashboardMetrics(notas, { ...periodo, empresas: null });
    expect(metrics.receivedCount).toBe(4);
    expect(metrics.unidadesDisponiveis).toEqual(expect.arrayContaining(["HSH", "MSH", "RVD", "LLT"]));
  });

  it("quem trabalha numa empresa só vê as unidades dela, nem filtrando outra", () => {
    const rvd = buildDashboardMetrics(notas, { ...periodo, empresas: ["rvd"] });
    expect(rvd.receivedCount).toBe(1);
    expect(rvd.unidadesDisponiveis).toEqual(["RVD"]);
    const tentando = buildDashboardMetrics(notas, { ...periodo, empresas: ["rvd"], unidade: "HSH" });
    expect(tentando.unidade).toBeNull();
    expect(tentando.receivedCount).toBe(1);
    expect(buildDashboardMetrics(notas, { ...periodo, empresas: ["amil"] }).unidadesDisponiveis).toEqual(["HSH", "MSH"]);
  });
});

describe("buildDashboardMetrics: sem agendamento e o rótulo da comparação", () => {
  const base = { supplierName: null, invoiceSupplierName: "F", invoiceSupplierCnpj: "11111111000111", invoiceTotalCents: 100, invoiceVolumeCount: 1, recipientCnpj: "06033403000113", createdAt: new Date("2026-11-01T08:00:00") };
  const notas = [
    { ...base, status: "completed" as const, scheduledFor: new Date("2026-12-03T09:00:00"), receivedAt: new Date("2026-12-03T10:00:00") },
    { ...base, status: "completed" as const, scheduledFor: new Date("2026-12-04T09:00:00"), receivedAt: new Date("2026-12-04T10:00:00"), semAgendamento: true },
    { ...base, status: "completed" as const, scheduledFor: new Date("2026-11-04T09:00:00"), receivedAt: new Date("2026-11-04T10:00:00"), semAgendamento: true },
  ];

  it("conta as recebidas sem agendamento no período e no mês anterior", () => {
    const metrics = buildDashboardMetrics(notas, { month: 12, year: 2026, now: new Date("2026-12-15T12:00:00") });
    expect(metrics.semAgendamento).toEqual({ notas: 1, recebidas: 2 });
    expect(metrics.anterior).toMatchObject({ notas: 1, semAgendamento: 1, mes: 11, deDia: 1, ateDia: 15, umDia: false });
  });

  it("num dia escolhido, compara com o mesmo dia do mês anterior", () => {
    const metrics = buildDashboardMetrics(notas, { month: 12, year: 2026, day: 4, now: new Date("2026-12-15T12:00:00") });
    expect(metrics.anterior).toMatchObject({ mes: 11, deDia: 4, ateDia: 4, umDia: true, notas: 1 });
  });
});
