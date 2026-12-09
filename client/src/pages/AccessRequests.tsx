import { EmptyState, Panel, PanelBody, PanelHeader } from "@/components/PortalKit";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { formatCnpj, roleLabel, type PortalRole, homePathFor } from "@/lib/portal";
import { Ban, Building2, CheckCircle2, KeyRound, Mail, Search, ShieldCheck, UserCheck, UserPlus, UsersRound, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatarCnpj } from "@shared/recipients";
import { presencaDe } from "@shared/presenca";
import { CORES_DA_SITUACAO } from "@/lib/presenca";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import PortalLayout from "./PortalLayout";
import BackupCard from "../components/BackupCard";
import NotasRepetidasCard from "../components/NotasRepetidasCard";
import CartazDaPortariaCard from "../components/CartazDaPortariaCard";
import EstadoDoSistemaCard from "../components/EstadoDoSistemaCard";
import SegurancaCard from "../components/SegurancaCard";
import LinkDeSenhaDialog, { type LinkDeSenha } from "../components/LinkDeSenhaDialog";
import AvatarDaConta from "../components/AvatarDaConta";
import CriarUsuarioDialog from "../components/CriarUsuarioDialog";
import EmailDaContaDialog, { type ContaComEmail } from "../components/EmailDaContaDialog";
import EmailsDeAvisoDialog, { type ContaComAvisos } from "../components/EmailsDeAvisoDialog";
import CaixaDeEntradaDeSugestoes from "../components/CaixaDeEntradaDeSugestoes";
import { cargoExisteNaEmpresa, ehCargoDeMesa, EMPRESAS, lerEmpresas, nomeCurtoDaEmpresa } from "@shared/empresas";

type PendingRequest = {
  id: number;
  name: string | null;
  email: string | null;
  role: PortalRole;
  companyName: string | null;
  companyCnpj: string | null;
};

/** Perfis internos que o administrador pode atribuir a uma conta já existente. */
const assignableRoles = ["admin", "operator", "planejador", "planejador_leitura", "portaria", "supplier"] as const;

/** Os perfis que o administrador pode dar ao aprovar um cadastro novo. */
const perfisDaSolicitacao = ["supplier", "operator", "planejador", "planejador_leitura", "portaria", "operacao"] as const;
type PerfilDaSolicitacao = (typeof perfisDaSolicitacao)[number];

/** O perfil que aparece selecionado: o pedido no cadastro, ou Operador se ele não estiver na lista. */
function perfilInicialDaSolicitacao(role: string): PerfilDaSolicitacao {
  return (perfisDaSolicitacao as readonly string[]).includes(role) ? (role as PerfilDaSolicitacao) : "operator";
}

/**
 * O que a tela diz depois de liberar um acesso.
 *
 * Quem libera precisa saber se a pessoa foi avisada: sem o e-mail, o recado de
 * que o login está valendo continua sendo trabalho do administrador — e é
 * melhor ele descobrir aqui do que pelo fornecedor ligando semana que vem.
 */
function avisoDeLiberacao(avisado: boolean) {
  return avisado
    ? "Acesso liberado. Avisamos por e-mail que o login está ativo."
    : "Acesso liberado. O aviso por e-mail não saiu — avise a pessoa de que o login já funciona.";
}

/**
 * Em que pé está uma conta, na linha dela.
 *
 * A pergunta aparece o dia inteiro — dá para pedir ao planejamento agora, ou a
 * pessoa não está? Até aqui o WhatsApp respondia isso, e mal. A bolinha nunca
 * vai sozinha: o rótulo escrito está sempre do lado, para quem não distingue
 * verde de âmbar não ficar sem a informação.
 */
function SeloDePresenca({ situacao, vistoEm, saiuEm }: { situacao?: string | null; vistoEm?: Date | string | null; saiuEm?: Date | string | null }) {
  // De minuto em minuto: "visto há 3 min" precisa virar "há 4 min" sozinho,
  // senão a tela aberta desde cedo mostra um horário que já passou.
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), 60_000);
    return () => clearInterval(relogio);
  }, []);

  const presenca = presencaDe({ situacao, vistoEm, saiuEm }, agora);
  return (
    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-faint">
      <span className={`size-2 shrink-0 rounded-full ${CORES_DA_SITUACAO[presenca.estado]}`} />
      <span className={presenca.presente ? "font-bold text-ink-soft" : ""}>{presenca.rotulo}</span>
      <span className="truncate">· {presenca.detalhe}</span>
    </span>
  );
}

type FiltroDePresenca = "todos" | "presentes" | "fora";

/**
 * Filtrar a lista por quem está no sistema agora.
 *
 * Com trinta contas, "quem está aí?" é ler trinta linhas. O filtro responde de
 * uma vez — e leva a contagem no próprio botão, porque metade das vezes a
 * pergunta acaba aí: quantos estão online.
 */
function FiltroDePresencaChips({
  valor,
  onEscolher,
  presentes,
  total,
}: {
  valor: FiltroDePresenca;
  onEscolher: (valor: FiltroDePresenca) => void;
  presentes: number;
  total: number;
}) {
  const opcoes: { chave: FiltroDePresenca; rotulo: string; conta: number }[] = [
    { chave: "todos", rotulo: "Todos", conta: total },
    { chave: "presentes", rotulo: "No sistema agora", conta: presentes },
    { chave: "fora", rotulo: "Fora do sistema", conta: total - presentes },
  ];
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-canvas p-1">
      {opcoes.map(opcao => {
        const ativo = valor === opcao.chave;
        return (
          <button
            key={opcao.chave}
            onClick={() => onEscolher(opcao.chave)}
            aria-pressed={ativo}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${ativo ? "bg-surface text-rvd-plum shadow-sm" : "text-ink-soft hover:text-ink"}`}
          >
            {opcao.rotulo}
            <span className={`ml-1.5 ${ativo ? "text-rvd-plum" : "text-ink-faint"}`}>{opcao.conta}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A conta passa no filtro escolhido? */
function passaNoFiltro(conta: { situacao?: string | null; vistoEm?: Date | string | null; saiuEm?: Date | string | null }, filtro: FiltroDePresenca, agora: Date) {
  if (filtro === "todos") return true;
  const presente = presencaDe(conta, agora).presente;
  return filtro === "presentes" ? presente : !presente;
}

export default function AccessRequests() {
  const [, setLocation] = useLocation();
  const auth = trpc.auth.me.useQuery();
  const utils = trpc.useUtils();
  const isAdmin = auth.data?.role === "admin";
  const pending = trpc.accessRequests.listPending.useQuery(undefined, { enabled: isAdmin });
  const staff = trpc.staff.list.useQuery(undefined, { enabled: isAdmin, refetchInterval: 60_000 });
  const fornecedores = trpc.staff.fornecedores.useQuery(undefined, { enabled: isAdmin, refetchInterval: 60_000 });
  const [buscaDeFornecedor, setBuscaDeFornecedor] = useState("");
  const [linkDeSenha, setLinkDeSenha] = useState<LinkDeSenha | null>(null);
  const [criarUsuario, setCriarUsuario] = useState(false);
  const [filtroDaEquipe, setFiltroDaEquipe] = useState<FiltroDePresenca>("todos");
  const [filtroDeFornecedores, setFiltroDeFornecedores] = useState<FiltroDePresenca>("todos");

  // O relógio da tela: quem estava online há cinco minutos deixa de estar sem
  // ninguém recarregar a página, e o filtro tem que acompanhar isso.
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), 60_000);
    return () => clearInterval(relogio);
  }, []);

  /**
   * O link de redefinição na mão de quem administra.
   *
   * Sem isto, a conta de quem não recebe o e-mail — spam da empresa, endereço
   * digitado errado, pessoa que saiu — ficava trancada para sempre: não havia
   * por onde ajudar de dentro.
   */
  const [contaDoEmail, setContaDoEmail] = useState<ContaComEmail | null>(null);
  const [contaDosAvisos, setContaDosAvisos] = useState<ContaComAvisos | null>(null);
  const gerarLinkDeSenha = trpc.staff.linkDeRedefinicao.useMutation({
    onSuccess: dados => setLinkDeSenha(dados),
    onError: erro => toast.error(erro.message),
  });

  // O perfil escolhido por solicitação. Começa no que a pessoa pediu no cadastro.
  const [perfisEscolhidos, setPerfisEscolhidos] = useState<Record<number, PerfilDaSolicitacao>>({});

  const decide = trpc.accessRequests.decide.useMutation({
    onSuccess: (result, variables) => {
      toast.success(variables.approve ? avisoDeLiberacao(result.avisado) : "Acesso recusado.");
      utils.accessRequests.listPending.invalidate();
      utils.staff.list.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const setRole = trpc.staff.setRole.useMutation({
    onSuccess: () => {
      toast.success("Perfil atualizado.");
      utils.staff.list.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const setEmpresas = trpc.staff.setEmpresas.useMutation({
    onSuccess: () => {
      toast.success("Empresas atualizadas. A conta passa a ver só as notas delas.");
      utils.staff.list.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const setAccess = trpc.staff.setAccess.useMutation({
    onSuccess: (result, variables) => {
      toast.success(variables.allowed ? avisoDeLiberacao(result.avisado) : "Acesso bloqueado. A conta não entra mais no sistema.");
      utils.staff.list.invalidate();
      utils.staff.fornecedores.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  /**
   * A equipe interna, separada por perfil.
   *
   * Numa lista só, achar o planejador no meio dos operadores era ler linha por
   * linha. A ordem é a da hierarquia de acesso — de quem vê tudo a quem vê uma
   * tela — e perfil sem ninguém não vira cabeçalho vazio.
   */
  const equipeAtiva = useMemo(() => (staff.data ?? []).filter(conta => conta.accessStatus !== "rejected"), [staff.data]);
  const equipePorPerfil = useMemo(() => {
    const ordem: PortalRole[] = ["admin", "operator", "planejador", "planejador_leitura", "portaria", "operacao"];
    return ordem
      .map(perfil => ({ perfil, contas: equipeAtiva.filter(conta => conta.role === perfil && passaNoFiltro(conta, filtroDaEquipe, agora)) }))
      .filter(grupo => grupo.contas.length > 0);
  }, [agora, equipeAtiva, filtroDaEquipe]);
  /**
   * As contas bloqueadas, num lugar só.
   *
   * Espalhadas pelos perfis, elas engordavam listas de gente que trabalha com
   * gente que não entra mais. Juntas, viram o que de fato são: uma lista para
   * revisar de vez em quando, e de onde se libera quem voltou.
   */
  const bloqueados = useMemo(() => [
    ...(staff.data ?? []).filter(conta => conta.accessStatus === "rejected").map(conta => ({ id: conta.id, nome: conta.name, email: conta.email, detalhe: roleLabel[conta.role as PortalRole] })),
    ...(fornecedores.data ?? []).filter(conta => conta.accessStatus === "rejected").map(conta => ({ id: conta.id, nome: conta.companyName || conta.name, email: conta.email, detalhe: conta.companyCnpj ? `Fornecedor · ${formatarCnpj(conta.companyCnpj)}` : "Fornecedor" })),
  ], [fornecedores.data, staff.data]);
  // A busca primeiro, a presença depois: assim a contagem dos botões fala do
  // que a busca deixou na tela, e não da lista inteira.
  const fornecedoresDaBusca = useMemo(() => {
    const texto = buscaDeFornecedor.trim().toLowerCase();
    const digitos = texto.replace(/\D/g, "");
    return (fornecedores.data ?? []).filter(conta => conta.accessStatus !== "rejected").filter(conta => {
      if (!texto) return true;
      const alvo = `${conta.companyName ?? ""} ${conta.name ?? ""} ${conta.email ?? ""}`.toLowerCase();
      return alvo.includes(texto) || (digitos.length > 0 && (conta.companyCnpj ?? "").includes(digitos));
    });
  }, [buscaDeFornecedor, fornecedores.data]);
  const fornecedoresFiltrados = useMemo(
    () => fornecedoresDaBusca.filter(conta => passaNoFiltro(conta, filtroDeFornecedores, agora)),
    [agora, filtroDeFornecedores, fornecedoresDaBusca],
  );
  const contar = (contas: { situacao?: string | null; vistoEm?: Date | string | null; saiuEm?: Date | string | null }[]) =>
    contas.filter(conta => presencaDe(conta, agora).presente).length;

  useEffect(() => {
    if (auth.data && auth.data.role !== "admin") {
      setLocation(homePathFor(auth.data.role as PortalRole));
    }
    if (auth.data === null) setLocation("/");
  }, [auth.data, setLocation]);

  if (!auth.data || !isAdmin) return <div className="min-h-screen bg-canvas" />;

  const requests = pending.data ?? [];
  const team = staff.data ?? [];

  return (
    <PortalLayout
      user={auth.data}
      title="Acessos ao sistema"
      subtitle="Todo cadastro novo passa por aqui antes de ter acesso, e é aqui que os perfis internos são definidos."
      actions={
        // Criar conta à mão era um botão na tela de Empresas, que saiu. O
        // lugar dele é aqui: é esta a tela de quem entra no sistema.
        <Button onClick={() => setCriarUsuario(true)} className="h-11 rounded-xl bg-brand px-5 font-bold text-white hover:bg-brand">
          <UserPlus className="size-4" />
          Criar usuário
        </Button>
      }
    >
      <div className="space-y-6">
        <Panel>
          <PanelHeader
            eyebrow="Aprovação"
            title="Solicitações pendentes"
            description="Nenhum cadastro entra sozinho: a conta fica sem acesso até você aprovar."
            icon={ShieldCheck}
            actions={
              <span className="rounded-lg bg-canvas px-3 py-1.5 font-display text-lg font-extrabold tabular-nums text-ink">
                {requests.length}
              </span>
            }
          />
          {pending.isLoading ? (
            <PanelBody>
              <p className="text-sm text-ink-soft">Carregando solicitações...</p>
            </PanelBody>
          ) : requests.length ? (
            <ul className="divide-y divide-line">
              {requests.map((request: PendingRequest) => (
                <li key={request.id} className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="min-w-0">
                    <p className="font-display text-base font-extrabold text-ink">
                      {request.companyName || request.name || "Novo acesso"}
                    </p>
                    <p className="mt-0.5 text-sm text-ink-soft">{request.email}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex rounded-full bg-rvd-plum-pale/60 px-2.5 py-1 text-[11px] font-bold text-rvd-plum">
                        {roleLabel[request.role]}
                      </span>
                      {request.companyCnpj && (
                        <span className="text-xs text-ink-faint">CNPJ {formatCnpj(request.companyCnpj)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <select
                      aria-label="Perfil desta conta ao aprovar"
                      value={perfisEscolhidos[request.id] ?? perfilInicialDaSolicitacao(request.role)}
                      onChange={evento => setPerfisEscolhidos(atuais => ({ ...atuais, [request.id]: evento.target.value as PerfilDaSolicitacao }))}
                      className="h-10 rounded-xl border border-line bg-surface px-3 text-xs font-bold text-rvd-plum"
                    >
                      {perfisDaSolicitacao.map(perfil => (
                        <option key={perfil} value={perfil}>{roleLabel[perfil]}</option>
                      ))}
                    </select>
                    <Button
                      onClick={() => decide.mutate({ userId: request.id, approve: false })}
                      disabled={decide.isPending}
                      variant="outline"
                      className="h-10 rounded-xl border-line px-4 text-xs font-bold text-state-stop hover:bg-state-stop-bg"
                    >
                      <X className="size-4" />
                      Recusar
                    </Button>
                    <Button
                      onClick={() => decide.mutate({ userId: request.id, approve: true, role: perfisEscolhidos[request.id] ?? perfilInicialDaSolicitacao(request.role) })}
                      disabled={decide.isPending}
                      className="h-10 rounded-xl bg-brand px-4 text-xs font-bold text-white hover:bg-brand/90"
                    >
                      <UserCheck className="size-4" />
                      Aprovar
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={CheckCircle2}
              title="Nenhuma solicitação pendente"
              description="Quando alguém pedir acesso ao sistema, o pedido aparece aqui para sua decisão."
            />
          )}
        </Panel>

        <Panel>
          <PanelHeader
            eyebrow="Equipe interna"
            title="Perfis de acesso"
            description="Defina o perfil de cada conta e bloqueie quem não deve mais entrar. Uma conta bloqueada continua no histórico, mas não acessa o sistema."
            icon={UsersRound}
          />
          <div className="border-b border-line px-5 py-3 sm:px-6">
            <FiltroDePresencaChips valor={filtroDaEquipe} onEscolher={setFiltroDaEquipe} presentes={contar(equipeAtiva)} total={equipeAtiva.length} />
          </div>
          {staff.isLoading ? (
            <PanelBody>
              <p className="text-sm text-ink-soft">Carregando equipe...</p>
            </PanelBody>
          ) : equipePorPerfil.length ? (
            <ul className="divide-y divide-line">
              {equipePorPerfil.flatMap(grupo => [
                <li key={`cabecalho-${grupo.perfil}`} className="bg-sunken px-5 py-2 sm:px-6">
                  <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-ink-faint">{roleLabel[grupo.perfil]} · {grupo.contas.length}</p>
                </li>,
                ...grupo.contas.map(member => {
                const blocked = member.accessStatus === "rejected";
                return (
                <li key={member.id} className="flex flex-col gap-3 px-5 py-4 sm:px-6">
                  <div className="flex min-w-0 items-start gap-3">
                    {/* De qual casa é a conta: a RVD opera o recebimento, a
                        Amil planeja. Antes as duas eram a mesma linha de
                        texto, e descobrir quem era de qual lado exigia ler o
                        e-mail letra por letra. */}
                    <AvatarDaConta email={member.email} nome={member.name} className="mt-0.5 size-9" />
                    <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">
                      {member.name || "Conta sem nome"}
                      {member.id === auth.data?.id && <span className="ml-2 text-xs font-bold text-ink-faint">(você)</span>}
                    </p>
                    <p className="mt-0.5 truncate text-sm text-ink-soft">{member.email || "E-mail não informado"}</p>
                    <SeloDePresenca situacao={member.situacao} vistoEm={member.vistoEm} saiuEm={member.saiuEm} />
                    {member.accessStatus !== "approved" && (
                      <span className={`mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${blocked ? "bg-state-stop-bg text-state-stop" : "bg-state-wait-bg text-state-wait"}`}>
                        {member.accessStatus === "pending" ? "Aguardando aprovação" : "Bloqueado — não entra no sistema"}
                      </span>
                    )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1 rounded-xl bg-canvas p-1">
                      {assignableRoles.map(option => {
                        const active = member.role === option;
                        return (
                          <button
                            key={option}
                            onClick={() => setRole.mutate({ userId: member.id, role: option })}
                            disabled={setRole.isPending || active || member.id === auth.data?.id}
                            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed ${
                              active ? "bg-surface text-rvd-plum shadow-sm" : "text-ink-soft hover:text-ink"
                            }`}
                          >
                            {roleLabel[option]}
                          </button>
                        );
                      })}
                    </div>
                    {/* A empresa decide quais notas a conta enxerga. Só quem
                        trabalha na mesa tem uma: o administrador vê as três. */}
                    {ehCargoDeMesa(member.role) && (() => {
                      const dela = lerEmpresas(member.empresasOperadas);
                      return (
                        <div className="flex flex-wrap gap-1 rounded-xl bg-canvas p-1" title="Empresas que a conta atende — dá para marcar mais de uma">
                          {EMPRESAS.map(empresa => {
                            const atual = dela.includes(empresa.codigo);
                            const existe = cargoExisteNaEmpresa(member.role, empresa.codigo);
                            // Desmarcar a única empresa deixaria a conta sem nota nenhuma.
                            const ultima = atual && dela.length === 1;
                            const proxima = atual ? dela.filter(codigo => codigo !== empresa.codigo) : [...dela, empresa.codigo];
                            return (
                              <button
                                key={empresa.codigo}
                                onClick={() => setEmpresas.mutate({ userId: member.id, empresas: proxima })}
                                disabled={setEmpresas.isPending || ultima || (!atual && !existe)}
                                aria-pressed={atual}
                                title={!atual && !existe ? "Esta empresa ainda não tem planejador" : ultima ? "A conta precisa atender ao menos uma empresa" : undefined}
                                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed ${
                                  atual ? "bg-surface text-rvd-plum shadow-sm" : "text-ink-soft hover:text-ink disabled:opacity-40"
                                }`}
                              >
                                {empresa.nome}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                    <Button
                      onClick={() => setContaDoEmail({ id: member.id, name: member.name, email: member.email })}
                      variant="outline"
                      className="h-9 rounded-xl border-line px-3.5 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale"
                    >
                      <Mail className="size-4" />
                      Corrigir e-mail
                    </Button>
                    <Button
                      onClick={() => gerarLinkDeSenha.mutate({ userId: member.id })}
                      disabled={gerarLinkDeSenha.isPending}
                      variant="outline"
                      className="h-9 rounded-xl border-line px-3.5 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale"
                    >
                      <KeyRound className="size-4" />
                      Link de senha
                    </Button>
                    {blocked ? (
                      <Button
                        onClick={() => setAccess.mutate({ userId: member.id, allowed: true })}
                        disabled={setAccess.isPending}
                        variant="outline"
                        className="h-9 rounded-xl border-line px-3.5 text-xs font-bold text-state-go hover:bg-state-go-bg"
                      >
                        <ShieldCheck className="size-4" />
                        Liberar
                      </Button>
                    ) : (
                      <Button
                        onClick={() => setAccess.mutate({ userId: member.id, allowed: false })}
                        disabled={setAccess.isPending}
                        variant="outline"
                        className="h-9 rounded-xl border-line px-3.5 text-xs font-bold text-state-stop hover:bg-state-stop-bg"
                      >
                        <Ban className="size-4" />
                        Bloquear
                      </Button>
                    )}
                  </div>
                </li>
                );
                }),
              ])}
            </ul>
          ) : (
            <EmptyState
              icon={UsersRound}
              title={filtroDaEquipe === "presentes" ? "Ninguém da equipe no sistema agora" : filtroDaEquipe === "fora" ? "Toda a equipe está no sistema" : "Nenhuma conta interna"}
              description={filtroDaEquipe === "todos" ? "Operadores, portaria e operação aparecem aqui depois do primeiro cadastro." : "Troque o filtro para ver as outras contas."}
            />
          )}
        </Panel>

        <Panel>
          <PanelHeader
            eyebrow="Logins de fornecedor"
            title="Quem entra de fora"
            description="As contas dos fornecedores ficam aqui, à parte da equipe interna: o que se decide nelas é se entram ou não, e por qual CNPJ enxergam as notas."
            icon={Building2}
          />
          <div className="border-b border-line px-5 py-3 sm:px-6">
            <div className="relative">
              <Search className="absolute left-3 top-3 size-4 text-rvd-plum" />
              <Input value={buscaDeFornecedor} onChange={evento => setBuscaDeFornecedor(evento.target.value)} placeholder="Buscar por nome, e-mail ou CNPJ..." className="h-10 border-line bg-surface pl-9 text-sm text-rvd-plum" />
            </div>
            <div className="mt-3">
              <FiltroDePresencaChips valor={filtroDeFornecedores} onEscolher={setFiltroDeFornecedores} presentes={contar(fornecedoresDaBusca)} total={fornecedoresDaBusca.length} />
            </div>
          </div>
          {fornecedores.isLoading ? (
            <PanelBody><p className="text-sm text-ink-soft">Carregando fornecedores...</p></PanelBody>
          ) : fornecedoresFiltrados.length ? (
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
              {fornecedoresFiltrados.map(conta => {
                const bloqueado = conta.accessStatus === "rejected";
                return (
                  <li key={conta.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="flex min-w-0 items-start gap-3">
                      <AvatarDaConta email={conta.email} nome={conta.companyName || conta.name} className="mt-0.5 size-9" />
                      <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink">{conta.companyName || conta.name || "Conta sem nome"}</p>
                      <p className="mt-0.5 truncate text-[13px] text-ink-soft">{conta.email || "E-mail não informado"}</p>
                      <SeloDePresenca situacao={conta.situacao} vistoEm={conta.vistoEm} saiuEm={conta.saiuEm} />
                      <p className="mt-0.5 text-[11px] text-ink-faint">
                        {conta.companyCnpj ? formatarCnpj(conta.companyCnpj) : "Sem CNPJ — não enxerga nota nenhuma"}
                        {conta.lastSignedIn ? ` · último acesso em ${new Date(conta.lastSignedIn).toLocaleDateString("pt-BR")}` : ""}
                      </p>
                      {/* Para quem o fornecedor entrega, lido das notas dele. Um login
                          só serve a mais de uma empresa — e quem opera cada uma só
                          vê as notas da sua. */}
                      {conta.empresas.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5" title="Empresas para as quais este fornecedor já entregou">
                          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint">Entrega para</span>
                          {conta.empresas.map(codigo => (
                            <span key={codigo} className="rounded-full bg-rvd-plum-pale px-2.5 py-0.5 text-[11px] font-bold text-rvd-plum">{nomeCurtoDaEmpresa(codigo)}</span>
                          ))}
                        </div>
                      )}
                      {conta.accessStatus !== "approved" && (
                        <span className={`mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${bloqueado ? "bg-state-stop-bg text-state-stop" : "bg-state-wait-bg text-state-wait"}`}>
                          {conta.accessStatus === "pending" ? "Aguardando aprovação" : "Bloqueado — não entra no sistema"}
                        </span>
                      )}
                      </div>
                    </div>
                    {/* Fornecedor não muda de perfil: ele é fornecedor. O que se
                        decide aqui é se a conta entra ou não — e, quando o
                        e-mail de redefinição não chega, dar a ele o link. */}
                    <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      onClick={() => setContaDoEmail({ id: conta.id, name: conta.name, email: conta.email })}
                      variant="outline"
                      className="h-9 rounded-xl border-line px-3.5 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale"
                    >
                      <Mail className="size-4" />
                      Corrigir e-mail
                    </Button>
                    <Button
                      onClick={() => setContaDosAvisos({ id: conta.id, name: conta.name, email: conta.email, emailsDeAviso: conta.emailsDeAviso })}
                      variant="outline"
                      className="h-9 rounded-xl border-line px-3.5 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale"
                    >
                      <Mail className="size-4" />
                      E-mails de aviso
                    </Button>
                    <Button
                      onClick={() => gerarLinkDeSenha.mutate({ userId: conta.id })}
                      disabled={gerarLinkDeSenha.isPending}
                      variant="outline"
                      className="h-9 shrink-0 rounded-xl border-line px-3.5 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale"
                    >
                      <KeyRound className="size-4" />
                      Link de senha
                    </Button>
                    <Button
                      onClick={() => setAccess.mutate({ userId: conta.id, allowed: bloqueado })}
                      disabled={setAccess.isPending}
                      variant="outline"
                      className={`h-9 shrink-0 rounded-xl border-line px-3.5 text-xs font-bold ${bloqueado ? "text-state-go hover:bg-state-go-bg" : "text-state-stop hover:bg-state-stop-bg"}`}
                    >
                      {bloqueado ? <><ShieldCheck className="size-4" />Liberar</> : <><Ban className="size-4" />Bloquear</>}
                    </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={Building2}
              title={filtroDeFornecedores === "presentes" ? "Nenhum fornecedor no sistema agora" : buscaDeFornecedor ? "Nenhum fornecedor encontrado" : "Nenhum fornecedor cadastrado"}
              description={filtroDeFornecedores !== "todos" ? "Troque o filtro para ver as outras contas." : buscaDeFornecedor ? "Tente outro nome, e-mail ou CNPJ." : "As contas aparecem aqui assim que o primeiro fornecedor se cadastrar."}
            />
          )}
        </Panel>

        {bloqueados.length > 0 && (
          <Panel>
            <PanelHeader
              eyebrow="Bloqueados"
              title="Contas sem acesso"
              description="Ficam fora das listas acima para não se misturarem com quem trabalha. Continuam no histórico das notas que registraram; só não entram mais."
              icon={Ban}
            />
            <ul className="divide-y divide-line">
              {bloqueados.map(conta => (
                <li key={conta.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">{conta.nome || "Conta sem nome"}</p>
                    <p className="mt-0.5 truncate text-[13px] text-ink-soft">{conta.email || "E-mail não informado"}</p>
                    <p className="mt-0.5 text-[11px] text-ink-faint">{conta.detalhe}</p>
                  </div>
                  <Button
                    onClick={() => setAccess.mutate({ userId: conta.id, allowed: true })}
                    disabled={setAccess.isPending}
                    variant="outline"
                    className="h-9 shrink-0 rounded-xl border-line px-3.5 text-xs font-bold text-state-go hover:bg-state-go-bg"
                  >
                    <ShieldCheck className="size-4" />
                    Liberar de novo
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <EstadoDoSistemaCard />
        <SegurancaCard />
      <CaixaDeEntradaDeSugestoes />
      <CartazDaPortariaCard />
      <NotasRepetidasCard />
      <BackupCard />
      <LinkDeSenhaDialog link={linkDeSenha} onFechar={() => setLinkDeSenha(null)} />
      <EmailDaContaDialog conta={contaDoEmail} onFechar={() => setContaDoEmail(null)} />
      <EmailsDeAvisoDialog open={Boolean(contaDosAvisos)} onOpenChange={aberto => { if (!aberto) setContaDosAvisos(null); }} conta={contaDosAvisos} />
      <CriarUsuarioDialog open={criarUsuario} onOpenChange={setCriarUsuario} onCriado={() => { void utils.staff.list.invalidate(); void utils.staff.fornecedores.invalidate(); }} />
      </div>
    </PortalLayout>
  );
}
