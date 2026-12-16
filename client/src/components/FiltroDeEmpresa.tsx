import { useEmpresaDoUsuario } from "@/lib/empresaDoUsuario";
import { EMPRESAS, type CodigoDaEmpresa } from "@shared/empresas";

/** As empresas que esta pessoa pode escolher: as do acesso dela, ou todas para o administrador. */
export function useEmpresasDoFiltro() {
  const { empresas } = useEmpresaDoUsuario();
  return EMPRESAS.filter(empresa => !empresas || empresas.includes(empresa.codigo));
}

/**
 * Amil, RVD ou LLT, para quem atende mais de uma.
 *
 * Só aparece para quem tem escolha: quem trabalha numa empresa só já vê só a
 * dela, e um filtro com uma opção seria um botão que não faz nada. O servidor
 * corta de novo — a escolha nunca abre uma empresa fora do acesso.
 */
export default function FiltroDeEmpresa({ value, onChange, escuro = false }: { value: CodigoDaEmpresa | ""; onChange: (valor: CodigoDaEmpresa | "") => void; escuro?: boolean }) {
  const empresas = useEmpresasDoFiltro();
  if (empresas.length < 2) return null;
  const opcoes: { codigo: CodigoDaEmpresa | ""; rotulo: string }[] = [{ codigo: "", rotulo: "Todas" }, ...empresas.map(empresa => ({ codigo: empresa.codigo, rotulo: empresa.curto }))];
  return (
    <div role="group" aria-label="Empresa" className={`flex flex-wrap items-center gap-1 rounded-xl border p-1 ${escuro ? "border-white/20 bg-white/10" : "border-line bg-surface"}`}>
      <span className={`px-2 text-[10px] font-bold uppercase tracking-[0.12em] ${escuro ? "text-white/70" : "text-ink-faint"}`}>Empresa</span>
      {opcoes.map(opcao => {
        const ativa = value === opcao.codigo;
        return (
          <button key={opcao.codigo || "todas"} type="button" aria-pressed={ativa} onClick={() => onChange(opcao.codigo)} className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${ativa ? "bg-rvd-plum text-white shadow-sm" : escuro ? "text-white/85 hover:bg-white/10" : "text-ink-soft hover:bg-canvas"}`}>
            {opcao.rotulo}
          </button>
        );
      })}
    </div>
  );
}
