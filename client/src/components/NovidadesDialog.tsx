import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

function dataCurta(data: string) {
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
}

/**
 * "Tivemos atualizações": a janela que aparece depois do login quando há
 * novidade que a pessoa ainda não viu.
 *
 * Aparece uma vez: ao fechar, fica gravado que ela já viu, e a janela só volta
 * quando entrar novidade nova. A lista e quem vê cada item estão em
 * shared/novidades.ts.
 */
export default function NovidadesDialog() {
  const utils = trpc.useUtils();
  const novidades = trpc.auth.novidades.useQuery(undefined, { staleTime: Infinity, refetchOnWindowFocus: false });
  const marcar = trpc.auth.marcarNovidadesVistas.useMutation({ onSuccess: () => utils.auth.novidades.setData(undefined, []) });
  const [aberta, setAberta] = useState(false);
  const lista = novidades.data ?? [];

  useEffect(() => {
    if (lista.length) setAberta(true);
  }, [lista.length]);

  function fechar() {
    setAberta(false);
    if (!marcar.isPending) marcar.mutate();
  }

  return (
    <Dialog open={aberta && lista.length > 0} onOpenChange={abrir => { if (!abrir) fechar(); }}>
      <DialogContent className="max-h-[calc(100vh-2rem)] w-[calc(100%-1rem)] overflow-y-auto rounded-[1.5rem] !border !border-line !bg-surface p-0 sm:max-w-lg [&>button]:text-white [&>button]:opacity-90">
        <div className="rounded-t-[1.5rem] bg-brand px-6 py-5 text-white">
          <DialogHeader>
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-on-brand-soft"><Sparkles className="size-4" />Novidades no RVDlog+</p>
            <DialogTitle className="mt-1 font-display text-2xl font-extrabold text-white">Tivemos atualizações</DialogTitle>
            <DialogDescription className="text-sm text-white/85">Veja o que mudou desde a sua última visita.</DialogDescription>
          </DialogHeader>
        </div>
        <ul className="space-y-3 px-6 py-5">
          {lista.map(novidade => (
            <li key={novidade.id} className="rounded-xl border border-line bg-canvas p-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-display text-base font-extrabold text-ink">{novidade.titulo}</p>
                <span className="shrink-0 text-[11px] font-semibold text-ink-faint">{dataCurta(novidade.data)}</span>
              </div>
              <p className="mt-1 text-sm leading-6 text-ink-soft">{novidade.texto}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-3 border-t border-line px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-ink-faint">Desenvolvido por <strong className="text-ink-soft">Mariano System</strong></p>
          <Button onClick={fechar} className="bg-brand font-bold text-white hover:bg-brand/90">Entendi</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
