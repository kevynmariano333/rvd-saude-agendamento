import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { Heart, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

function dataCurta(data: string) {
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
}

/**
 * A janela que aparece depois do login quando há algo que a pessoa ainda não
 * viu: uma mensagem da equipe (como a de boas-festas) e/ou as atualizações do
 * portal.
 *
 * Aparece uma vez só: fica gravado que a pessoa viu no momento em que a janela
 * abre, e não ao fechar. Quem vê e fecha o navegador sem clicar em nada não a
 * recebe de novo no próximo login. A janela só volta quando entrar coisa nova. A lista e quem vê cada item estão em
 * shared/novidades.ts.
 */
export default function NovidadesDialog() {
  const utils = trpc.useUtils();
  const novidades = trpc.auth.novidades.useQuery(undefined, { staleTime: Infinity, refetchOnWindowFocus: false });
  const marcar = trpc.auth.marcarNovidadesVistas.useMutation({ onSuccess: () => utils.auth.novidades.setData(undefined, []) });
  const [aberta, setAberta] = useState(false);
  // O que esta janela está mostrando. Fica guardado aqui porque, ao marcar como
  // visto, a lista do servidor esvazia — e a janela não pode sumir junto.
  const [lista, setLista] = useState<NonNullable<typeof novidades.data>>([]);
  const mensagens = lista.filter(item => item.tipo === "mensagem");
  const atualizacoes = lista.filter(item => item.tipo !== "mensagem");
  const ehMensagem = mensagens.length > 0;

  const { mutate: marcarComoVisto } = marcar;
  useEffect(() => {
    const novas = novidades.data ?? [];
    if (!novas.length) return;
    setLista(novas);
    setAberta(true);
    marcarComoVisto();
  }, [novidades.data, marcarComoVisto]);

  function fechar() {
    setAberta(false);
  }

  return (
    <Dialog open={aberta && lista.length > 0} onOpenChange={abrir => { if (!abrir) fechar(); }}>
      <DialogContent className="max-h-[calc(100vh-2rem)] w-[calc(100%-1rem)] overflow-y-auto rounded-[1.5rem] !border !border-line !bg-surface p-0 sm:max-w-lg [&>button]:text-white [&>button]:opacity-90">
        <div className="rounded-t-[1.5rem] bg-brand px-6 py-5 text-white">
          <DialogHeader>
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-on-brand-soft">
              {ehMensagem ? <Heart className="size-4" /> : <Sparkles className="size-4" />}
              {ehMensagem ? "Mensagem da equipe RVDlog+" : "Novidades no RVDlog+"}
            </p>
            <DialogTitle className="mt-1 font-display text-2xl font-extrabold text-white">{ehMensagem ? mensagens[0].titulo : "Tivemos atualizações"}</DialogTitle>
            <DialogDescription className="text-sm text-white/85">{ehMensagem ? "Boas festas!" : "Veja o que mudou desde a sua última visita."}</DialogDescription>
          </DialogHeader>
        </div>

        {mensagens.map(mensagem => (
          <div key={mensagem.id} className="px-6 pt-5">
            <div className="space-y-3 text-[15px] leading-7 text-ink">
              {mensagem.texto.split("\n\n").map((paragrafo, indice) => <p key={indice}>{paragrafo}</p>)}
            </div>
            {mensagem.assinatura && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-xs text-ink-soft">Com carinho,</p>
                <p className="font-display text-lg font-extrabold text-ink">{mensagem.assinatura}</p>
                {/* A mesma pessoa: o nome e, logo abaixo, a assinatura do sistema. */}
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-rvd-plum">Mariano System</p>
              </div>
            )}
          </div>
        ))}

        {atualizacoes.length > 0 && (
          <div className="px-6 py-5">
            {ehMensagem && <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-rvd-plum">Também tivemos atualizações</p>}
            <ul className="space-y-3">
              {atualizacoes.map(novidade => (
                <li key={novidade.id} className="rounded-xl border border-line bg-canvas p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-display text-base font-extrabold text-ink">{novidade.titulo}</p>
                    <span className="shrink-0 text-[11px] font-semibold text-ink-faint">{dataCurta(novidade.data)}</span>
                  </div>
                  <p className="mt-1 text-sm leading-6 text-ink-soft">{novidade.texto}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className={`flex flex-col gap-3 border-t border-line px-6 py-4 sm:flex-row sm:items-center ${ehMensagem ? "sm:justify-end" : "sm:justify-between"} ${atualizacoes.length ? "" : "mt-5"}`}>
          {/* Na mensagem, a Mariano System já está na assinatura: o crédito não se repete no rodapé. */}
          {!ehMensagem && <p className="text-[11px] text-ink-faint">Desenvolvido por <strong className="text-ink-soft">Mariano System</strong></p>}
          <Button onClick={fechar} className="bg-brand font-bold text-white hover:bg-brand/90">{ehMensagem ? "Obrigado!" : "Entendi"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
