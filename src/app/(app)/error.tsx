'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <Card role="alert" className="border-dashed p-8 text-center">
      <p className="eyebrow mb-2">algo deu errado</p>
      <h1 className="font-display text-3xl tracking-tight">Não foi possível carregar esta tela</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Pode ser uma falha passageira na conexão. Tente de novo; se continuar, recarregue a página daqui a pouco.
      </p>
      {error.digest && <p className="mt-2 text-xs text-muted-foreground">Código do erro: {error.digest}</p>}
      <Button className="mt-6" onClick={() => retry()}>
        Tentar de novo
      </Button>
    </Card>
  );
}
