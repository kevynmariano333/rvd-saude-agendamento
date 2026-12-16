// De qual empresa é quem está operando — e, portanto, quais notas ele enxerga.
//
// O escopo por fornecedor (escopoDeNotas.ts) responde "esta nota é do meu
// CNPJ?". Este responde outra pergunta, para quem trabalha na mesa: "esta nota
// é de um cliente que eu atendo?". O operador da RVD não lê o que vai para o
// Hospital, e o planejador da Amil não lê o que vai para a LLT. Não é
// preferência de tela: é informação comercial de um cliente na mão de quem
// trabalha para outro.
//
// A regra mora aqui, num lugar só, e não nas rotas: uma rota nova que esquecer
// dela já nasce coberta pelo middleware que chama estas funções.

import type { UserRole } from "../drizzle/schema";
import { UNIDADES } from "../shared/recipients";
import { empresaPorCodigo, lerEmpresas, notaNoEscopo, type EscopoDeEmpresas } from "../shared/empresas";

export type UsuarioDeEmpresa = { role: UserRole; empresasOperadas?: string | null };

/** Os cargos de mesa: quem opera as notas de uma empresa. */
const CARGOS_DA_MESA: UserRole[] = ["operator", "planejador", "planejador_leitura"];

/**
 * As empresas que este usuário atende, ou null quando não há corte.
 *
 * Sem corte: o administrador, que é quem cuida das três; e quem não trabalha
 * na mesa — fornecedor, portaria, operação —, que tem outros limites.
 *
 * Cargo de mesa sem empresa marcada vale Amil. O portal nasceu só com ela, e
 * trancar para fora uma conta que sempre operou seria pior do que o contrário.
 * Mas é "Amil", nunca "todas": faltar o cadastro não pode abrir as outras duas.
 *
 * Uma conta pode atender mais de uma — quem cuida da RVD e da LLT ao mesmo
 * tempo —, e aí a lista tem as duas.
 */
export function empresasDoUsuario(user: UsuarioDeEmpresa): EscopoDeEmpresas {
  if (!CARGOS_DA_MESA.includes(user.role)) return null;
  return lerEmpresas(user.empresasOperadas);
}

/** Esta nota, pelo CNPJ de quem a recebe, está dentro do que o usuário atende? */
export function usuarioAtendeANota(user: UsuarioDeEmpresa, recipientCnpj: string | null | undefined): boolean {
  return notaNoEscopo(empresasDoUsuario(user), recipientCnpj);
}

/**
 * O recorte quando a pessoa escolhe uma empresa no filtro da tela.
 *
 * A escolha só estreita: quem atende a RVD e pede a LLT continua vendo a RVD,
 * e não a LLT. Sem escolha, ou com uma que não existe, vale o acesso inteiro.
 */
export function empresasEscolhidas(user: UsuarioDeEmpresa, escolhida?: string | null): EscopoDeEmpresas {
  const acesso = empresasDoUsuario(user);
  const codigo = empresaPorCodigo(escolhida)?.codigo;
  if (!codigo) return acesso;
  if (!acesso) return [codigo];
  return acesso.includes(codigo) ? [codigo] : acesso;
}

/** As siglas das unidades dentro de um recorte, na ordem do cadastro. */
export function siglasNoEscopo(escopo: EscopoDeEmpresas): string[] {
  return UNIDADES.filter(unidade => !escopo || escopo.includes(unidade.empresa)).map(unidade => unidade.sigla);
}
