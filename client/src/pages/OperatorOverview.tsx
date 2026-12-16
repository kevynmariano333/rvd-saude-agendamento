import { faixaDaNota, MINIMO_PARA_RANQUEAR, type NotaDoFornecedor } from "@shared/qualificacaoDoFornecedor";
import { indiceDoMes, nomeDoDiaDaSemana, variacaoPercentual } from "@shared/indiceDeRecebimento";
import { PainelDeSemAgendamento } from "@/components/DashboardSemAgendamento";
import FiltroDeEmpresa from "@/components/FiltroDeEmpresa";
import type { CodigoDaEmpresa } from "@shared/empresas";
import { BarraEm3D, barraEm3DStyle, RotuloEm3D } from "@/components/BarraEm3D";
import { SegmentedControl } from "@/components/PortalKit";
import { useTheme } from "@/contexts/ThemeContext";
import { homePathFor, isPortalSchedulingDesk, type PortalRole } from "@/lib/portal";
import LoadingTruck from "@/components/LoadingTruck";
import { trpc } from "@/lib/trpc";
import { CalendarCheck2, CalendarX2, ClipboardX, CalendarDays, Clock3, PackageCheck, Trophy, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLocation } from "wouter";
import PortalLayout from "./PortalLayout";

const MESES_CURTOS = ["jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

export default function OperatorOverview() {
  const [, setLocation] = useLocation();
  const auth = trpc.auth.me.useQuery();
  const today = new Date();
  const [month, setMonth] = useState(() => today.getMonth() + 1);
  const [year, setYear] = useState(() => today.getFullYear());
  // 0 é o mês inteiro. O painel abre assim porque a leitura do mês é a que
  // responde "como estamos", e o dia é um recorte que se pede.
  const [day, setDay] = useState(0);
  // Uma unidade recorta o painel inteiro; vazio é a empresa toda.
  const [unidade, setUnidade] = useState("");
  // Amil, RVD ou LLT, para quem atende mais de uma. Trocar de empresa limpa a
  // unidade: a unidade escolhida antes pode não ser da empresa nova.
  const [empresa, setEmpresaEscolhida] = useState<CodigoDaEmpresa | "">("");
  const setEmpresa = (valor: CodigoDaEmpresa | "") => { setEmpresaEscolhida(valor); setUnidade(""); };
  // O mesmo gráfico em duas escalas: o mês por dia, e o ano por mês.
  const [chartScale, setChartScale] = useState<"dia" | "mes">("dia");
  // Clicar numa unidade na legenda esconde ou mostra a sua série no gráfico.
  const [unidadesOcultas, setUnidadesOcultas] = useState<string[]>([]);
  const alternarUnidade = (sigla: string) =>
    setUnidadesOcultas(atuais => (atuais.includes(sigla) ? atuais.filter(item => item !== sigla) : [...atuais, sigla]));
  // O card dos fornecedores responde duas perguntas diferentes: quem mais
  // entrega, e quem entrega melhor. Volume sozinho premia o maior, não o bom.
  const [visaoDoRanking, setVisaoDoRanking] = useState<"qualificacao" | "volume">("qualificacao");
  const { theme } = useTheme();
  /**
   * A cor de cada unidade na barra.
   *
   * Duas séries no mesmo gráfico precisam ser distinguíveis também por quem não
   * enxerga cor como a maioria: este par passou na conferência de separação
   * para protanopia, deuteranopia e tritanopia, nos dois modos, contra a
   * superfície de cada um. Trocar um dos dois no olho quebra isso.
   *
   * "Outros" é a nota que veio sem destinatário reconhecido — acervo antigo. É
   * um resto, não uma terceira unidade, e por isso fica em cinza.
   */
  const coresDasUnidades: Record<string, string> = theme === "dark"
    ? { HSH: "#4B2BFF", MSH: "#8DD3F5", RVD: "#B07CD8", LLT: "#D9A441", Outros: "#6B7280" }
    : { HSH: "#3A1BD6", MSH: "#4FA3D9", RVD: "#7B3FA8", LLT: "#B07A12", Outros: "#9AA1AE" };
  const chartInk = theme === "dark"
    ? { grid: "#2A303D", axis: "#A6AEC1", axisFaint: "#7C8497", bar: "#3FA47D", barMuted: "#22382F", label: "#58BE97", cursor: "#1E222C", tooltipBg: "#191D27", tooltipLine: "#2A303D", media: "#D58BD5" }
    : { grid: "#E5E8EF", axis: "#5A6275", axisFaint: "#8B93A6", bar: "#39c99b", barMuted: "#cfe9dd", label: "#169b75", cursor: "#F6F7FA", tooltipBg: "#FFFFFF", tooltipLine: "#E5E8EF", media: "#782078" };
  const analytics = trpc.analytics.dashboard.useQuery({ month, year, day: day || undefined, unidade: unidade || undefined, empresa: empresa || undefined }, { placeholderData: anterior => anterior });
  const logout = trpc.auth.logout.useMutation({ onSuccess: () => setLocation("/") });
  const daysInMonth = new Date(year, month, 0).getDate();
  // Trocar de mês pode deixar para trás um dia que lá não existe — 31 vindo de
  // um mês de 31 para setembro. Nesse caso o painel volta ao mês inteiro.
  useEffect(() => { if (day > daysInMonth) setDay(0); }, [day, daysInMonth]);
  useEffect(() => { if (auth.data && !isPortalSchedulingDesk(auth.data.role as PortalRole)) setLocation(homePathFor(auth.data.role as PortalRole)); if (auth.data === null) setLocation("/"); }, [auth.data, setLocation]);
  if (auth.isLoading) return <LoadingTruck label="Preparando o dashboard" />;
  if (!auth.data || !isPortalSchedulingDesk(auth.data.role as PortalRole)) return <div className="min-h-screen bg-canvas" />;
  const data = analytics.data;
  const monthName = new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(new Date(year, month - 1, 1));
  const yearOptions = Array.from({ length: 5 }, (_, index) => today.getFullYear() - 2 + index);
  const dayOptions = Array.from({ length: daysInMonth }, (_, index) => index + 1);
  // O período é o que o painel está mostrando, e é assim que ele se apresenta.
  const periodLabel = day ? `${day} de ${monthName} de ${year}` : `${monthName} de ${year}`;
  // No mês que está em curso o gráfico para em hoje: os dias que ainda não
  // chegaram só ocupariam espaço vazio. Mês passado continua inteiro.
  const hoje = new Date();
  const mesEmCurso = hoje.getFullYear() === year && hoje.getMonth() + 1 === month;
  const diasDoMes = (data?.dailyReceived ?? []).filter(item => !mesEmCurso || item.day <= hoje.getDate());
  const chartSeries =
    chartScale === "dia"
      ? diasDoMes.map(item => ({ ...item, key: item.day }))
      : (data?.monthlyReceived ?? []).map(item => ({ ...item, key: item.month }));
  // Só entram na legenda as unidades que aparecem no período. Uma série
  // sempre em zero ocupa legenda e não diz nada.
  const unidadesNoGrafico = ["HSH", "MSH", "RVD", "LLT", "Outros"].filter(sigla =>
    chartSeries.some(item => Number((item as Record<string, unknown>)[sigla] ?? 0) > 0),
  );
  const unidadesVisiveis = unidadesNoGrafico.filter(sigla => !unidadesOcultas.includes(sigla));
  const volumesDoPeriodo = data?.receivedVolumes ?? 0;
  const periodShort = day ? `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}` : monthName;
  const indice = indiceDoMes(data?.dailyReceived ?? [], year, month, hoje);
  // O trecho do mês anterior com que os cartões se comparam, dito por extenso.
  const comparadoCom = data ? rotuloDoAnterior(data.anterior) : "";
  const noDia = data?.noDiaCombinado;
  const pctNoDia = noDia?.combinadas ? (noDia.noDia / noDia.combinadas) * 100 : null;
  const pctNoDiaAntes = data?.anterior.combinadas ? (data.anterior.noDia / data.anterior.combinadas) * 100 : null;
  // Quanto do que entrou chegou sem data combinada. Aqui, subir é piorar.
  const pctSemAgendamento = data?.semAgendamento.recebidas ? (data.semAgendamento.notas / data.semAgendamento.recebidas) * 100 : null;
  const pctSemAgendamentoAntes = data?.anterior.notas ? (data.anterior.semAgendamento / data.anterior.notas) * 100 : null;
  const unidadesDoFiltro = data?.unidadesDisponiveis ?? [];
  // As barras de cada unidade ficam lado a lado, e não empilhadas: a média do
  // dia (a soma de todas) só cabe no gráfico quando ele mostra uma série só.
  const mostrarMedia = chartScale === "dia" && indice.mediaPorDiaUtil > 0 && unidadesNoGrafico.length === 1 && unidadesVisiveis.length === 1;
  const abrirLista = (status: string) => setLocation(`/operador?status=${status}`);
  return <PortalLayout user={auth.data} title="Dashboard" subtitle="Acompanhe indicadores, recebimentos e prioridades da operação." onLogout={() => logout.mutate()}><div className="space-y-4">
    <section className="flex flex-col gap-4 panel p-4 shadow-sm sm:p-5 xl:flex-row xl:items-center xl:justify-between">
      <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Visão operacional{unidade ? ` · ${unidade}` : ""}</p><h2 className="mt-1 font-display text-2xl font-extrabold text-ink first-letter:uppercase">{periodLabel}</h2></div>
      <div className="flex flex-wrap items-center gap-2">
        <FiltroDeEmpresa value={empresa} onChange={setEmpresa} />
        {unidadesDoFiltro.length > 1 && <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1" role="group" aria-label="Unidade">
          <ChipDeUnidade ativo={!unidade} onClick={() => setUnidade("")}>Todas</ChipDeUnidade>
          {unidadesDoFiltro.map(sigla => <ChipDeUnidade key={sigla} ativo={unidade === sigla} cor={coresDasUnidades[sigla]} onClick={() => setUnidade(atual => (atual === sigla ? "" : sigla))}>{sigla}</ChipDeUnidade>)}
        </div>}
        <FilterSelect label="Dia" value={day} onChange={value => setDay(Number(value))}><option value={0}>Mês inteiro</option>{dayOptions.map(option => <option key={option} value={option}>{String(option).padStart(2, "0")}</option>)}</FilterSelect><FilterSelect label="Mês" value={month} onChange={value => setMonth(Number(value))}>{MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</FilterSelect><FilterSelect label="Ano" value={year} onChange={value => setYear(Number(value))}>{yearOptions.map(option => <option key={option} value={option}>{option}</option>)}</FilterSelect>
      </div>
    </section>

    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <CartaoEm3D cor="#782078" icon={PackageCheck} label="Notas recebidas" valor={(data?.receivedCount ?? 0).toLocaleString("pt-BR")} detalhe={formatCurrency(data?.receivedTotalCents ?? 0)} variacao={textoDaVariacao(variacaoPercentual(data?.receivedCount ?? 0, data?.anterior.notas ?? 0), comparadoCom)} onClick={() => abrirLista("received")} />
      <CartaoEm3D cor="#2C7FB0" icon={CalendarDays} label="Agendadas" valor={(data?.scheduledCount ?? 0).toLocaleString("pt-BR")} detalhe={formatCurrency(data?.scheduledTotalCents ?? 0)} variacao={{ texto: `Confirmadas em ${periodShort}` }} onClick={() => abrirLista("scheduled")} />
      <CartaoEm3D cor="#B8780F" icon={Clock3} label="Pendentes" valor={(data?.pendingCount ?? 0).toLocaleString("pt-BR")} detalhe={formatCurrency(data?.pendingTotalCents ?? 0)} variacao={{ texto: data?.pendingBasis ? `Espera média de ${formatDuration(data.averageWaitMinutes)}` : "Nenhuma aguardando" }} onClick={() => abrirLista("pending")} />
      <CartaoEm3D cor="#1F8A63" icon={CalendarCheck2} label="Chegou no dia do agendamento" valor={pctNoDia === null ? "—" : `${pctNoDia.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} detalhe={noDia?.combinadas ? `${noDia.noDia.toLocaleString("pt-BR")} de ${noDia.combinadas.toLocaleString("pt-BR")} entregas agendadas` : "Sem entregas agendadas no período"} variacao={pctNoDia !== null && pctNoDiaAntes !== null ? textoDaVariacao(pctNoDia - pctNoDiaAntes, comparadoCom, "p.p.") : { texto: "Sem base para comparar" }} />
      <CartaoEm3D cor="#C2571A" icon={CalendarX2} label="Chegou em outra data" valor={pctNoDia === null ? "—" : `${(100 - pctNoDia).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} detalhe={noDia?.combinadas ? `${(noDia.combinadas - noDia.noDia).toLocaleString("pt-BR")} de ${noDia.combinadas.toLocaleString("pt-BR")} entregas agendadas` : "Sem entregas agendadas no período"} variacao={pctNoDia !== null && pctNoDiaAntes !== null ? textoDaVariacao(pctNoDiaAntes - pctNoDia, comparadoCom, "p.p.") : { texto: "Sem base para comparar" }} />
      <CartaoEm3D cor="#B0365F" icon={ClipboardX} label="Recebidas sem agendamento" valor={pctSemAgendamento === null ? "—" : `${pctSemAgendamento.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} detalhe={data?.semAgendamento.recebidas ? `${data.semAgendamento.notas} de ${data.semAgendamento.recebidas} notas recebidas` : "Sem notas recebidas no período"} variacao={pctSemAgendamento !== null && pctSemAgendamentoAntes !== null ? textoDaVariacao(pctSemAgendamento - pctSemAgendamentoAntes, comparadoCom, "p.p.") : { texto: "Sem base para comparar" }} onClick={() => setLocation("/operador/relatorios/sem-agendamento")} />
    </section>

    <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
      <section className="min-w-0 panel p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Índice de recebimento</p><h2 className="mt-1 font-display text-xl font-extrabold text-ink">{chartScale === "dia" ? `Notas recebidas por dia em ${monthName}` : `Notas recebidas por mês em ${year}`}</h2></div><SegmentedControl value={chartScale} onChange={setChartScale} options={[{ value: "dia", label: "Por dia" }, { value: "mes", label: "Por mês" }]} className="shrink-0" /></div>
        {chartScale === "dia" && indice.diasUteis > 0 && <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <MiniIndice titulo="Média por dia útil" valor={indice.mediaPorDiaUtil.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} detalhe="notas" />
          <MiniIndice titulo="Melhor dia" valor={indice.melhorDia ? String(indice.melhorDia.total) : "—"} detalhe={indice.melhorDia ? `notas · ${nomeDoDiaDaSemana(year, month, indice.melhorDia.day)} ${String(indice.melhorDia.day).padStart(2, "0")}/${String(month).padStart(2, "0")}` : "sem recebimentos"} onClick={indice.melhorDia ? () => setDay(indice.melhorDia!.day) : undefined} />
          <MiniIndice titulo="Dia útil mais fraco" valor={indice.diaMaisFraco ? String(indice.diaMaisFraco.total) : "—"} detalhe={indice.diaMaisFraco ? `notas · ${nomeDoDiaDaSemana(year, month, indice.diaMaisFraco.day)} ${String(indice.diaMaisFraco.day).padStart(2, "0")}/${String(month).padStart(2, "0")}` : "sem recebimentos"} onClick={indice.diaMaisFraco ? () => setDay(indice.diaMaisFraco!.day) : undefined} />
          <MiniIndice titulo="Dias com recebimento" valor={`${indice.diasUteisComRecebimento} de ${indice.diasUteis}`} detalhe="dias úteis" />
        </div>}
        {/* O número junto do gráfico: quem quer o valor não deveria ter que passar o mouse barra a barra para somar. */}{Boolean(data?.receivedCount) && <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-3 text-[16px]"><span className="basis-full text-ink-soft">Em {periodShort}: <strong className="font-display text-base font-extrabold text-ink">{volumesDoPeriodo.toLocaleString("pt-BR")}</strong> volume(s) em <strong className="font-display text-base font-extrabold text-ink">{(data?.receivedCount ?? 0).toLocaleString("pt-BR")}</strong> nota(s)</span>{(data?.receivedPorUnidade ?? []).filter(item => item.notas > 0).map(item => {
              const oculta = unidadesOcultas.includes(item.sigla);
              return (
                <button
                  key={item.sigla}
                  type="button"
                  onClick={() => alternarUnidade(item.sigla)}
                  aria-pressed={!oculta}
                  title={oculta ? `Mostrar ${item.sigla} no gráfico` : `Esconder ${item.sigla} do gráfico`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 transition hover:bg-canvas ${oculta ? "opacity-40" : ""}`}
                >
                  <span className="size-2.5 rounded-full" style={{ background: coresDasUnidades[item.sigla] }} />
                  <strong className="text-ink">{item.sigla}</strong> {item.notas.toLocaleString("pt-BR")} {item.notas === 1 ? "nota" : "notas"} · {item.volumes.toLocaleString("pt-BR")} vol.
                </button>
              );
            })}{mostrarMedia && <span className="inline-flex items-center gap-1.5 px-2 py-1 text-ink-soft"><span className="w-4 border-t-2 border-dashed" style={{ borderColor: chartInk.media }} />Média por dia útil</span>}</div>}<div className="mt-3 h-64 overflow-x-auto xl:h-[22rem]"><div className="h-full" style={{ minWidth: chartSeries.length * 40 }}>{chartSeries.some(item => item.total > 0) ? <ResponsiveContainer width="100%" height="100%"><BarChart data={chartSeries} margin={{ top: 22, right: 8, left: 0, bottom: 0 }} barGap={4} barCategoryGap="10%" onClick={estado => { const chave = Number((estado as { activePayload?: { payload?: { key?: number } }[] })?.activePayload?.[0]?.payload?.key); if (!chave) return; if (chartScale === "dia") setDay(atual => (atual === chave ? 0 : chave)); else { setMonth(chave); setChartScale("dia"); } }}><CartesianGrid vertical={false} stroke={chartInk.grid} strokeDasharray="3 3" /><XAxis dataKey="label" interval="preserveStartEnd" tickLine={false} axisLine={false} tick={{ fill: chartInk.axis, fontSize: 14 }} /><YAxis allowDecimals={false} width={40} tickLine={false} axisLine={false} tick={{ fill: chartInk.axisFaint, fontSize: 14 }} /><Tooltip cursor={{ fill: chartInk.cursor }} contentStyle={{ borderRadius: 12, background: chartInk.tooltipBg, borderColor: chartInk.tooltipLine, color: "inherit" }} content={<TooltipDoGrafico unidades={unidadesNoGrafico} cores={coresDasUnidades} media={chartScale === "dia" ? indice.mediaPorDiaUtil : 0} />} />{unidadesVisiveis.map(sigla => (<Bar key={sigla} dataKey={sigla} name={sigla} fill={coresDasUnidades[sigla]} shape={BarraEm3D as never} maxBarSize={60} cursor="pointer" isAnimationActive={false}><LabelList dataKey={sigla} content={RotuloEm3D as never} /></Bar>))}{mostrarMedia && <ReferenceLine y={indice.mediaPorDiaUtil} stroke={chartInk.media} strokeDasharray="6 4" strokeWidth={2} />}</BarChart></ResponsiveContainer> : <EmptyChart month={chartScale === "dia" ? monthName : String(year)} />}</div></div></section>
      <CalendarioDeRecebimento ano={year} mes={month} dias={data?.dailyReceived ?? []} diaEscolhido={day} hoje={hoje} onEscolher={dia => setDay(atual => (atual === dia ? 0 : dia))} />
    </section>

    <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <section className="panel p-4 shadow-sm sm:p-5"><p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Índice por dia da semana</p><h2 className="mt-1 font-display text-lg font-extrabold text-ink">Média de notas por dia</h2>
        {indice.diaMaisForte ? <><div className="mt-3 h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={indice.porDiaDaSemana.map(item => ({ ...item, rotulo: item.media.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) }))} margin={{ top: 24, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%"><CartesianGrid vertical={false} stroke={chartInk.grid} strokeDasharray="3 3" /><XAxis dataKey="nome" tickLine={false} axisLine={false} tick={{ fill: chartInk.axis, fontSize: 13 }} /><YAxis hide /><Tooltip cursor={{ fill: chartInk.cursor }} content={<TooltipDaSemana />} /><Bar dataKey="media" fill="#B97AB9" isAnimationActive={false} shape={((props: unknown) => BarraEm3D({ ...(props as object), fill: (props as { payload?: { nome?: string } }).payload?.nome === indice.diaMaisForte?.nome ? "#782078" : "#B97AB9" })) as never}><LabelList dataKey="rotulo" content={RotuloEm3D as never} /></Bar></BarChart></ResponsiveContainer></div>
        <p className="mt-2 text-xs text-ink-soft"><strong className="text-ink">{nomeCompletoDoDia(indice.diaMaisForte.nome)}</strong> concentra <strong className="text-ink">{(indice.diaMaisForte.participacao * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%</strong> dos recebimentos de {monthName}.</p></> : <VazioPequeno texto={`Sem recebimentos em ${monthName}`} />}
      </section>
      <RoscaDaSituacao situacao={data?.situacao} onAbrir={abrirLista} />
      <section className="panel p-4 shadow-sm sm:p-5"><p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Recebimento por unidade</p><h2 className="mt-1 font-display text-lg font-extrabold text-ink">Notas e volumes em {periodShort}</h2>
        {(data?.receivedPorUnidade ?? []).some(item => item.notas > 0) ? <ul className="mt-4 space-y-4">{[...(data?.receivedPorUnidade ?? [])].filter(item => item.notas > 0).sort((a, b) => b.notas - a.notas).map((item, _, lista) => {
          const maior = Math.max(...lista.map(linha => linha.notas));
          return <li key={item.sigla}><button type="button" onClick={() => item.sigla !== "Outros" && setUnidade(atual => (atual === item.sigla ? "" : item.sigla))} className="w-full text-left" title={item.sigla === "Outros" ? undefined : `Ver só ${item.sigla}`}><span className="flex items-center gap-3"><strong className="w-12 shrink-0 text-sm text-ink">{item.sigla}</strong><span className="h-5 rounded-md" style={{ width: `${Math.max(6, (item.notas / maior) * 72)}%`, ...barraEm3DStyle(coresDasUnidades[item.sigla] ?? "#782078") }} /><strong className="shrink-0 text-sm text-ink">{item.notas.toLocaleString("pt-BR")}</strong></span><span className="mt-1 block pl-[3.75rem] text-[11px] text-ink-soft">{item.volumes.toLocaleString("pt-BR")} volumes · {data?.receivedCount ? Math.round((item.notas / data.receivedCount) * 100) : 0}% das notas</span></button></li>;
        })}</ul> : <VazioPequeno texto={`Sem recebimentos em ${periodShort}`} />}
      </section>
    </section>

    {(data?.receivedPorUnidade ?? []).some(item => item.notas > 0 || item.notasAntes > 0) && <DesempenhoPorUnidade linhas={data?.receivedPorUnidade ?? []} dias={diasDoMes} cores={coresDasUnidades} diasUteis={chartScale === "dia" || !day ? indice.diasUteis : 0} mostrarMedia={!day} comparadoCom={comparadoCom} onEscolher={sigla => setUnidade(atual => (atual === sigla ? "" : sigla))} />}

    <section className="panel p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Fornecedores</p><h2 className="mt-1 font-display text-xl font-extrabold text-ink">{visaoDoRanking === "volume" ? "Notas recebidas no período" : "Qualificação no período"}</h2></div><span className="rounded-xl bg-rvd-plum-pale p-2.5 text-rvd-plum"><Trophy className="size-5" /></span></div><SegmentedControl value={visaoDoRanking} onChange={setVisaoDoRanking} options={[{ value: "qualificacao", label: "Qualificação" }, { value: "volume", label: "Volume" }]} className="mt-4" />{visaoDoRanking === "volume" ? (data?.topSuppliers.length ? <ol className="mt-3 divide-y divide-line">{data.topSuppliers.map((supplier, index) => <li key={supplier.name} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rvd-plum-pale text-sm font-extrabold text-rvd-plum">{index + 1}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-rvd-plum">{supplier.name}</span><span className="mt-1 block h-1.5 rounded-full bg-sunken"><span className="block h-1.5 rounded-full" style={{ width: `${(supplier.notesReceived / data.topSuppliers[0].notesReceived) * 100}%`, ...barraEm3DStyle("#782078") }} /></span></span><span className="text-right"><span className="block text-lg font-extrabold text-rvd-plum">{supplier.notesReceived}</span><span className="block text-[10px] font-bold uppercase tracking-wide text-ink-soft">notas</span></span></li>)}</ol> : <EmptyRanking month={periodLabel} />) : <RankingDeQualificacao linhas={data?.qualificacao ?? []} periodo={periodLabel} />}</section>
    <PainelDeSemAgendamento month={month} year={year} day={day} empresa={empresa} /></div></PortalLayout>;
}

/** "vs. 1–15 de nov." no mês, "vs. 15/11" num dia. */
function rotuloDoAnterior({ mes, deDia, ateDia, umDia }: { mes: number; deDia: number; ateDia: number; umDia: boolean }) {
  if (umDia) return `vs. ${String(deDia).padStart(2, "0")}/${String(mes).padStart(2, "0")}`;
  return `vs. ${deDia}–${ateDia} de ${MESES_CURTOS[mes - 1]}`;
}

function textoDaVariacao(valor: number | null, comparadoCom: string, unidade = "%"): { texto: string; sentido?: "sobe" | "desce" | "igual" } {
  if (valor === null) return { texto: `Sem base ${comparadoCom.replace("vs.", "em")}` };
  const arredondado = Math.round(valor * 10) / 10;
  if (arredondado === 0) return { texto: `Igual ${comparadoCom.replace("vs.", "a")}`, sentido: "igual" };
  return { texto: `${Math.abs(arredondado).toLocaleString("pt-BR")}${unidade === "%" ? "%" : ` ${unidade}`} ${comparadoCom}`, sentido: arredondado > 0 ? "sobe" : "desce" };
}

/** Puxa uma cor para o escuro: é a lateral e a base dos cartões em 3D. */
function escurecer(cor: string, peso: number) {
  const numero = parseInt(cor.slice(1), 16);
  const canal = (deslocamento: number) => Math.round(((numero >> deslocamento) & 255) * (1 - peso)).toString(16).padStart(2, "0");
  return `#${canal(16)}${canal(8)}${canal(0)}`;
}

function CartaoEm3D({ cor, icon: Icon, label, valor, detalhe, variacao, onClick }: { cor: string; icon: React.ComponentType<{ className?: string }>; label: string; valor: string; detalhe: string; variacao: { texto: string; sentido?: "sobe" | "desce" | "igual" }; onClick?: () => void }) {
  const seta = variacao.sentido === "sobe" ? "▲" : variacao.sentido === "desce" ? "▼" : "";
  const Corpo = onClick ? "button" : "div";
  return (
    <Corpo type={onClick ? "button" : undefined} onClick={onClick} className={`relative flex flex-col overflow-hidden rounded-2xl p-5 text-left text-white transition ${onClick ? "hover:-translate-y-0.5 active:translate-y-0.5" : ""}`} style={{ background: `linear-gradient(155deg, ${cor} 0%, ${escurecer(cor, 0.28)} 100%)`, boxShadow: `0 6px 0 ${escurecer(cor, 0.45)}, 0 12px 22px rgba(20, 10, 30, 0.22), inset 0 1px 0 rgba(255,255,255,0.25)` }}>
      <span className="pointer-events-none absolute -right-6 -top-8 size-28 rounded-full bg-white/10" />
      <span className="flex items-start justify-between gap-2"><span className="min-h-[2.6em] text-[10px] font-bold uppercase leading-[1.3] tracking-[0.07em] text-white/85">{label}</span><span className="shrink-0 rounded-lg bg-white/20 p-1.5 shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)]"><Icon className="size-4" /></span></span>
      <span className="mt-3 block font-display text-[2.1rem] font-extrabold leading-none drop-shadow-[0_2px_0_rgba(0,0,0,0.18)]">{valor}</span>
      <span className="mt-1.5 block text-sm font-bold text-white/90">{detalhe}</span>
      <span className="mt-2 block text-xs text-white/85">{seta && <strong className="mr-1">{seta}</strong>}{variacao.texto}</span>
    </Corpo>
  );
}

function ChipDeUnidade({ ativo, cor, onClick, children }: { ativo: boolean; cor?: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-pressed={ativo} className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition ${ativo ? "bg-rvd-plum text-white shadow-sm" : "text-ink-soft hover:bg-canvas"}`}>{cor && <span className="size-2.5 rounded-[3px]" style={{ background: cor }} />}{children}</button>;
}

function MiniIndice({ titulo, valor, detalhe, onClick }: { titulo: string; valor: string; detalhe: string; onClick?: () => void }) {
  const Corpo = onClick ? "button" : "div";
  return <Corpo type={onClick ? "button" : undefined} onClick={onClick} className={`rounded-xl bg-canvas px-3 py-2.5 text-left shadow-[inset_0_-2px_0_rgba(0,0,0,0.06)] ${onClick ? "transition hover:bg-rvd-plum-pale" : ""}`}><span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint">{titulo}</span><span className="mt-0.5 block"><strong className="font-display text-xl font-extrabold text-ink">{valor}</strong> <span className="text-xs text-ink-soft">{detalhe}</span></span></Corpo>;
}

function VazioPequeno({ texto }: { texto: string }) { return <div className="mt-4 flex min-h-40 items-center justify-center rounded-2xl bg-canvas text-sm font-bold text-rvd-plum">{texto}</div>; }

function nomeCompletoDoDia(curto: string) {
  return ({ Seg: "Segunda", Ter: "Terça", Qua: "Quarta", Qui: "Quinta", Sex: "Sexta", "Sáb": "Sábado", Dom: "Domingo" } as Record<string, string>)[curto] ?? curto;
}

function TooltipDaSemana({ active, payload }: { active?: boolean; payload?: { payload: { nome: string; media: number; total: number; dias: number } }[] }) {
  if (!active || !payload?.length) return null;
  const linha = payload[0].payload;
  return <div className="rounded-xl border border-line bg-surface px-3.5 py-3 text-[13px] shadow-lg"><p className="font-display font-extrabold text-ink">{nomeCompletoDoDia(linha.nome)}</p><p className="mt-1 text-ink-soft">Média de <strong className="text-ink">{linha.media.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</strong> notas</p><p className="text-ink-soft">{linha.total} notas em {linha.dias} {linha.dias === 1 ? "dia" : "dias"}</p></div>;
}

/**
 * O mês como calendário: cada dia mais escuro quanto mais notas entraram.
 *
 * Mostra de relance o que o gráfico de barras mostra em detalhe — a semana
 * pesada, o dia vazio no meio do mês. Clicar num dia recorta o painel nele.
 */
function CalendarioDeRecebimento({ ano, mes, dias, diaEscolhido, hoje, onEscolher }: { ano: number; mes: number; dias: { day: number; total: number; volumes: number }[]; diaEscolhido: number; hoje: Date; onEscolher: (dia: number) => void }) {
  const primeiro = new Date(ano, mes - 1, 1).getDay();
  const maior = Math.max(1, ...dias.map(dia => dia.total));
  const mesEmCurso = hoje.getFullYear() === ano && hoje.getMonth() + 1 === mes;
  const futuro = (dia: number) => new Date(ano, mes - 1, dia) > hoje && !(mesEmCurso && dia === hoje.getDate());
  const intensidades = [0.12, 0.3, 0.5, 0.72, 1];
  return (
    <section className="min-w-0 panel p-4 shadow-sm sm:p-5">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Calendário de recebimento</p>
      <h2 className="mt-1 font-display text-lg font-extrabold text-ink">Quanto mais escuro, mais notas</h2>
      <div className="mt-4 grid grid-cols-7 gap-1.5 text-center">
        {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(nome => <span key={nome} className="pb-1 text-[10px] font-bold uppercase tracking-wide text-ink-faint">{nome}</span>)}
        {Array.from({ length: primeiro }, (_, indice) => <span key={`vazio-${indice}`} />)}
        {dias.map(dia => {
          const semana = new Date(ano, mes - 1, dia.day).getDay();
          const fimDeSemana = semana === 0 || semana === 6;
          const ainda = futuro(dia.day);
          const nivel = dia.total > 0 ? Math.min(4, Math.floor((dia.total / maior) * 4.999)) : -1;
          const alfa = nivel >= 0 ? intensidades[nivel] : 0;
          const escuro = nivel >= 2;
          return (
            <button
              key={dia.day}
              type="button"
              disabled={ainda}
              onClick={() => onEscolher(dia.day)}
              title={ainda ? undefined : `${String(dia.day).padStart(2, "0")}/${String(mes).padStart(2, "0")}: ${dia.total} ${dia.total === 1 ? "nota" : "notas"} · ${dia.volumes} volumes`}
              className={`relative flex aspect-[1.05] flex-col justify-between rounded-lg p-1 text-left text-[10px] font-bold transition enabled:hover:-translate-y-0.5 ${ainda ? "border border-dashed border-line text-ink-faint" : nivel < 0 ? (fimDeSemana ? "bg-canvas text-ink-faint" : "bg-sunken text-ink-faint") : escuro ? "text-white" : "text-rvd-plum"} ${diaEscolhido === dia.day ? "ring-2 ring-rvd-plum ring-offset-1 ring-offset-[var(--color-surface,#fff)]" : ""}`}
              style={nivel >= 0 ? { background: `rgba(120, 32, 120, ${alfa})`, boxShadow: "inset 0 -3px 0 rgba(0,0,0,0.18), 0 2px 3px rgba(40,10,40,0.15)" } : undefined}
            >
              <span>{dia.day}</span>
              {!ainda && <span className="self-end text-[11px] font-extrabold">{dia.total || "–"}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between text-[11px] text-ink-faint"><span>menos</span><span className="flex gap-1">{intensidades.map(alfa => <span key={alfa} className="size-3 rounded-[3px]" style={{ background: `rgba(120, 32, 120, ${alfa})` }} />)}</span><span>mais</span></div>
    </section>
  );
}

const FATIAS_DA_SITUACAO = [
  { chave: "concluidas", nome: "Concluídas", cor: "#2F9E6E", status: "completed" },
  { chave: "recebidas", nome: "Recebidas", cor: "#7B3FA8", status: "received" },
  { chave: "agendadas", nome: "Agendadas", cor: "#4FA3D9", status: "scheduled" },
  { chave: "pendentes", nome: "Pendentes", cor: "#D9A441", status: "pending" },
  { chave: "recusadas", nome: "Recusadas", cor: "#C8453F", status: "rejected" },
] as const;

/**
 * A rosca em 3D: uma elipse deitada com espessura.
 *
 * O Recharts não faz pizza em 3D, então ela é desenhada à mão: a mesma rosca
 * empilhada várias vezes, cada camada mais escura e um pixel mais baixa, e a de
 * cima na cor da fatia. A borda que sobra embaixo é a espessura.
 */
function RoscaDaSituacao({ situacao, onAbrir }: { situacao?: Record<(typeof FATIAS_DA_SITUACAO)[number]["chave"], number>; onAbrir: (status: string) => void }) {
  const [destaque, setDestaque] = useState<string | null>(null);
  const fatias = FATIAS_DA_SITUACAO.map(fatia => ({ ...fatia, valor: situacao?.[fatia.chave] ?? 0 }));
  const total = fatias.reduce((soma, fatia) => soma + fatia.valor, 0);
  const cx = 110, cy = 70, rx = 100, ry = 58, interno = 0.62, profundidade = 18;
  const ponto = (angulo: number, escala: number, deslocamento: number) => [cx + rx * escala * Math.cos(angulo), cy + deslocamento + ry * escala * Math.sin(angulo)] as const;
  const caminho = (de: number, ate: number, deslocamento: number) => {
    const grande = ate - de > Math.PI ? 1 : 0;
    const [x1, y1] = ponto(de, 1, deslocamento), [x2, y2] = ponto(ate, 1, deslocamento), [x3, y3] = ponto(ate, interno, deslocamento), [x4, y4] = ponto(de, interno, deslocamento);
    return `M${x1} ${y1} A${rx} ${ry} 0 ${grande} 1 ${x2} ${y2} L${x3} ${y3} A${rx * interno} ${ry * interno} 0 ${grande} 0 ${x4} ${y4} Z`;
  };
  let inicio = -Math.PI / 2;
  const arcos = fatias.filter(fatia => fatia.valor > 0).map(fatia => {
    const fim = inicio + (fatia.valor / total) * Math.PI * 2;
    const arco = { ...fatia, de: inicio, ate: fim === inicio + Math.PI * 2 ? fim - 0.0001 : fim };
    inicio = fim;
    return arco;
  });
  return (
    <section className="panel p-4 shadow-sm sm:p-5">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Situação das notas</p>
      <h2 className="mt-1 font-display text-lg font-extrabold text-ink">Clique para abrir a lista</h2>
      {total ? (
        <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row lg:flex-col 2xl:flex-row">
          <div className="relative shrink-0">
            <svg width={220} height={cy * 2 + profundidade + 4} viewBox={`0 0 220 ${cy * 2 + profundidade + 4}`} role="img" aria-label="Situação das notas">
              {Array.from({ length: profundidade }, (_, indice) => profundidade - indice).map(camada => arcos.map(arco => <path key={`${arco.chave}-${camada}`} d={caminho(arco.de, arco.ate, camada)} fill={escurecer(arco.cor, 0.35)} />))}
              {arcos.map(arco => (
                <path key={arco.chave} d={caminho(arco.de, arco.ate, destaque === arco.chave ? -4 : 0)} fill={arco.cor} stroke="rgba(255,255,255,0.55)" strokeWidth={1} className="cursor-pointer transition" onMouseEnter={() => setDestaque(arco.chave)} onMouseLeave={() => setDestaque(null)} onClick={() => onAbrir(arco.status)}>
                  <title>{`${arco.nome}: ${arco.valor} (${Math.round((arco.valor / total) * 100)}%)`}</title>
                </path>
              ))}
            </svg>
            <span className="pointer-events-none absolute left-1/2 top-[74px] -translate-x-1/2 -translate-y-1/2 text-center"><strong className="block font-display text-lg font-extrabold leading-none text-ink">{total.toLocaleString("pt-BR")}</strong><span className="text-[10px] font-bold text-ink-soft">notas</span></span>
          </div>
          <ul className="w-full min-w-0 space-y-1.5">
            {fatias.map(fatia => (
              <li key={fatia.chave}>
                <button type="button" onClick={() => onAbrir(fatia.status)} onMouseEnter={() => setDestaque(fatia.chave)} onMouseLeave={() => setDestaque(null)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-sm transition hover:bg-canvas ${destaque === fatia.chave ? "bg-canvas" : ""}`}>
                  <span className="size-3 shrink-0 rounded-[3px]" style={barraEm3DStyle(fatia.cor)} />
                  <span className="text-ink-soft">{fatia.nome}</span>
                  <strong className="ml-auto text-ink">{fatia.valor}</strong>
                  <span className="w-10 text-right text-xs text-ink-faint">{Math.round((fatia.valor / total) * 100)}%</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : <VazioPequeno texto="Sem notas no período" />}
    </section>
  );
}

type LinhaDaUnidade = { sigla: string; notas: number; volumes: number; valorCents: number; notasAntes: number; combinadas: number; noDia: number };

function DesempenhoPorUnidade({ linhas, dias, cores, diasUteis, mostrarMedia, comparadoCom, onEscolher }: { linhas: LinhaDaUnidade[]; dias: Record<string, number | string>[]; cores: Record<string, string>; diasUteis: number; mostrarMedia: boolean; comparadoCom: string; onEscolher: (sigla: string) => void }) {
  const visiveis = linhas.filter(linha => linha.notas > 0 || linha.notasAntes > 0);
  return (
    <section className="panel p-4 shadow-sm sm:p-5">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Desempenho por unidade</p>
      <h2 className="mt-1 font-display text-lg font-extrabold text-ink">Comparado ao mesmo período do mês anterior</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-line text-left text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint"><th className="py-2 pr-3">Unidade</th><th className="px-3">Notas</th><th className="px-3">Volumes</th><th className="px-3">Valor</th>{mostrarMedia && <th className="px-3">Média/dia útil</th>}<th className="px-3">Chegou no dia</th><th className="px-3">{comparadoCom}</th><th className="pl-3">Tendência do mês</th></tr></thead>
          <tbody>
            {visiveis.map(linha => {
              const variacao = variacaoPercentual(linha.notas, linha.notasAntes);
              const pct = linha.combinadas ? Math.round((linha.noDia / linha.combinadas) * 100) : null;
              const serie = dias.map(dia => Number(dia[linha.sigla] ?? 0));
              const totalNoMes = serie.reduce((soma, valor) => soma + valor, 0);
              return (
                <tr key={linha.sigla} className="cursor-pointer border-b border-line transition last:border-0 hover:bg-canvas" onClick={() => linha.sigla !== "Outros" && onEscolher(linha.sigla)}>
                  <td className="py-2.5 pr-3"><span className="inline-flex items-center gap-2 font-extrabold text-ink"><span className="size-3 rounded-[3px]" style={barraEm3DStyle(cores[linha.sigla] ?? "#782078")} />{linha.sigla}</span></td>
                  <td className="px-3 font-extrabold text-ink">{linha.notas.toLocaleString("pt-BR")}</td>
                  <td className="px-3 text-ink-soft">{linha.volumes.toLocaleString("pt-BR")}</td>
                  <td className="px-3 text-ink-soft">{formatCurrency(linha.valorCents)}</td>
                  {mostrarMedia && <td className="px-3 text-ink-soft">{diasUteis ? (totalNoMes / diasUteis).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</td>}
                  <td className="px-3">{pct === null ? <span className="text-ink-faint">—</span> : <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${pct >= 90 ? "bg-state-go-bg text-state-go" : pct >= 75 ? "bg-state-wait-bg text-state-wait" : "bg-state-stop-bg text-state-stop"}`}>{pct}%</span>}</td>
                  <td className={`px-3 text-xs font-extrabold ${variacao === null ? "text-ink-faint" : variacao >= 0 ? "text-state-go" : "text-state-stop"}`}>{variacao === null ? "sem base" : `${variacao >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(variacao))}%`}</td>
                  <td className="pl-3"><MiniLinha valores={serie} cor={cores[linha.sigla] ?? "#782078"} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MiniLinha({ valores, cor }: { valores: number[]; cor: string }) {
  if (valores.length < 2) return <span className="text-ink-faint">—</span>;
  const largura = 132, altura = 30, maior = Math.max(1, ...valores);
  const pontos = valores.map((valor, indice) => `${(indice / (valores.length - 1)) * largura},${altura - 3 - (valor / maior) * (altura - 6)}`).join(" ");
  return <svg width={largura} height={altura} aria-hidden="true"><polyline points={pontos} fill="none" stroke={cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></svg>;
}

/**
 * O que entrou pela portaria hoje. A operação de agendamentos não trabalha no
 * pátio, mas precisa saber qual fornecedor e qual transportadora chegaram — e
 * o registro continua aqui depois que o caminhão vai embora.
 */
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

function FilterSelect({ label, value, onChange, children }: { label: string; value: number; onChange: (value: string) => void; children: React.ReactNode }) { return <label className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-rvd-plum"><span>{label}</span><select value={value} onChange={event => onChange(event.target.value)} className="bg-transparent text-sm font-extrabold outline-none">{children}</select></label>; }



/**
 * O que o dia mostra quando o mouse para em cima dele.
 *
 * O total de notas, a divisão por unidade e os volumes. Os volumes ficam aqui, e
 * não como uma segunda barra: nota e volume são contagens de escalas diferentes
 * — um dia de 30 notas pode ter 800 volumes —, e pôr as duas no mesmo eixo faria
 * uma esmagar a outra ou exigiria um segundo eixo, que é o jeito clássico de um
 * gráfico mentir.
 */
function TooltipDoGrafico({ active, payload, label, unidades, cores, media = 0 }: {
  active?: boolean;
  payload?: { payload: Record<string, number | string> }[];
  label?: string;
  unidades: string[];
  cores: Record<string, string>;
  /** A média por dia útil do mês, para o dia dizer se ficou acima ou abaixo. */
  media?: number;
}) {
  if (!active || !payload?.length) return null;
  const linha = payload[0].payload;
  const total = Number(linha.total ?? 0);
  const volumes = Number(linha.volumes ?? 0);
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-3 text-[13px] shadow-lg">
      <p className="font-display font-extrabold text-ink">{label}</p>
      <p className="mt-1 text-ink-soft">
        <strong className="text-ink">{total}</strong> nota{total === 1 ? "" : "s"} recebida{total === 1 ? "" : "s"}
      </p>
      <ul className="mt-2 space-y-1">
        {unidades.map(sigla => (
          <li key={sigla} className="flex items-center gap-2 text-ink-soft">
            <span className="size-2 rounded-full" style={{ background: cores[sigla] }} />
            {sigla}: <strong className="text-ink">{Number(linha[sigla] ?? 0)}</strong>
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-line pt-2 text-ink-soft">
        <strong className="text-ink">{volumes.toLocaleString("pt-BR")}</strong> volume{volumes === 1 ? "" : "s"}
      </p>
      {media > 0 && (
        <p className={`mt-1 text-xs font-bold ${total >= media ? "text-state-go" : "text-state-wait"}`}>
          {Math.abs(Math.round(((total - media) / media) * 100))}% {total >= media ? "acima" : "abaixo"} da média por dia útil
        </p>
      )}
    </div>
  );
}

function EmptyChart({ month }: { month: string }) { return <div className="flex h-full flex-col items-center justify-center rounded-2xl bg-canvas text-center"><PackageCheck className="size-8 text-rvd-plum" /><p className="mt-3 text-sm font-bold text-rvd-plum">Sem recebimentos em {month}</p><p className="mt-1 max-w-xs text-xs text-ink-soft">Os recebimentos confirmados aparecerão aqui por dia.</p></div>; }

function EmptyRanking({ month }: { month: string }) { return <div className="mt-6 flex min-h-44 flex-col items-center justify-center rounded-2xl bg-canvas text-center"><UsersRound className="size-8 text-rvd-plum" /><p className="mt-3 text-sm font-bold text-rvd-plum">Sem fornecedores no ranking</p><p className="mt-1 max-w-xs text-xs text-ink-soft">As notas recebidas em {month} formarão este ranking.</p></div>; }

function formatDuration(totalMinutes: number) { if (totalMinutes < 60) return `${totalMinutes} min`; const hours = Math.floor(totalMinutes / 60); const minutes = totalMinutes % 60; return minutes ? `${hours}h ${minutes}min` : `${hours}h`; }
function formatCurrency(cents: number) { return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100); }

/** A cor da faixa: verde é bom, vermelho é quem precisa de conversa. */
const corDaFaixa: Record<string, string> = {
  "ótimo": "bg-state-go-bg text-state-go",
  "bom": "bg-state-go-bg text-state-go",
  "atenção": "bg-state-wait-bg text-state-wait",
  "crítico": "bg-state-stop-bg text-state-stop",
  "sem base": "bg-rvd-plum-pale text-rvd-plum",
};

/**
 * O ranking de qualificação do fornecedor.
 *
 * Volume sozinho premia o maior, não o melhor: quem manda trezentas notas
 * aparece em primeiro mesmo entregando metade fora do dia. A nota responde a
 * outra pergunta — dá para contar com esse fornecedor?
 *
 * Os dois números que a formam ficam à vista, e não só o resultado: "87" não
 * diz a ninguém o que cobrar na próxima reunião; "chegou no dia em 8 de 10 e
 * teve 1 recusa" diz.
 *
 * O "de 10" conta datas combinadas, e não notas: a entrega remarcada duas
 * vezes queimou três datas da doca, e é assim que ela aparece aqui.
 */
/**
 * A linha de baixo de cada fornecedor: o que forma a nota, em palavras.
 *
 * O não comparecimento vem nomeado, e não só subentendido no "5 de 7". É o
 * número que a operação leva para a reunião com o fornecedor, e ele precisa
 * estar escrito do jeito que se fala dele.
 */
function resumoDoFornecedor(linha: NotaDoFornecedor) {
  const plural = (quantidade: number, singular: string, plural: string) => `${quantidade} ${quantidade > 1 ? plural : singular}`;
  const partes = [
    linha.comDataCombinada > 0
      ? `Chegou no dia em ${linha.noPrazo} de ${plural(linha.comDataCombinada, "data combinada", "datas combinadas")}`
      : "Sem data combinada para cobrar",
  ];
  if (linha.datasFuradas > 0) partes.push(plural(linha.datasFuradas, "não comparecimento", "não comparecimentos"));
  if (linha.recusadas > 0) partes.push(plural(linha.recusadas, "recusa", "recusas"));
  // "0 entregas" era o jeito mais confuso de dizer que o fornecedor só deixou
  // datas passarem: parece um erro de conta, e não a notícia que é.
  partes.push(linha.entregas > 0 ? plural(linha.entregas, "entrega", "entregas") : "nenhuma entrega concluída");
  return partes.join(" · ");
}

/** As cores da barra de cada faixa de nota. */
const CORES_DA_FAIXA_3D: Record<ReturnType<typeof faixaDaNota>, string> = {
  "sem base": "#9AA1AE",
  "ótimo": "#3BA56B",
  "bom": "#4F9CB8",
  "atenção": "#D9A441",
  "crítico": "#C8453F",
};

function RankingDeQualificacao({ linhas, periodo }: { linhas: NotaDoFornecedor[]; periodo: string }) {
  // Clicar numa linha destaca esse fornecedor e apaga os outros, para comparar um a um.
  const [destacado, setDestacado] = useState<string | null>(null);
  if (!linhas.length) {
    return (
      <div className="mt-6 flex min-h-44 flex-col items-center justify-center rounded-2xl bg-canvas text-center">
        <UsersRound className="size-8 text-rvd-plum" />
        <p className="mt-3 text-sm font-bold text-rvd-plum">Sem entregas para qualificar</p>
        <p className="mt-1 max-w-xs text-xs text-ink-soft">As entregas de {periodo} que chegaram a um desfecho formarão esta nota.</p>
      </div>
    );
  }
  return (
    <>
      <ol className="mt-3 grid gap-x-8 xl:grid-cols-2">
        {linhas.map((linha, indice) => {
          const faixa = faixaDaNota(linha.nota);
          return (
            <li key={linha.cnpj} onClick={() => setDestacado(atual => (atual === linha.cnpj ? null : linha.cnpj))} className={`flex cursor-pointer items-center gap-3 border-b border-line py-2 transition ${destacado && destacado !== linha.cnpj ? "opacity-30" : ""}`}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rvd-plum-pale text-sm font-extrabold text-rvd-plum">
                {linha.temBase ? indice + 1 : "—"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-rvd-plum" title={linha.nome}>{linha.nome}</span>
                <span className="mt-0.5 block text-[11px] text-ink-soft">
                  {resumoDoFornecedor(linha)}
                </span>
                {linha.nota !== null && (
                  <span className="mt-1 block h-1.5 rounded-full bg-sunken">
                    <span className="block h-1.5 rounded-full" style={{ width: `${linha.nota}%`, ...barraEm3DStyle(CORES_DA_FAIXA_3D[faixa]) }} />
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right">
                {linha.nota === null ? (
                  <span className="block rounded-lg bg-rvd-plum-pale px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-rvd-plum">
                    sem base
                  </span>
                ) : (
                  <>
                    <span className="block font-display text-lg font-extrabold text-ink">{linha.nota}</span>
                    <span className={`block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${corDaFaixa[faixa]}`}>{faixa}</span>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 border-t border-line pt-3 text-[11px] leading-5 text-ink-faint">
        A nota junta pontualidade (chegou no dia combinado) e aceitação (não foi recusada), com o mesmo peso.
        A pontualidade conta datas, não notas: remarcar não apaga o dia perdido, e cada data confirmada que
        passa em branco entra como mais uma, sem esperar a carga chegar. Quem tem menos de{" "}
        {MINIMO_PARA_RANQUEAR} entregas ou faltas no período aparece sem nota: pouco volume vira ranking por
        acaso.
      </p>
    </>
  );
}
