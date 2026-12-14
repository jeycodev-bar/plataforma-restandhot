import { healthSchema } from '@plataforma/contracts';
import { useQuery } from '@tanstack/react-query';

/** Esqueleto: verifica la conexión con la API usando el contrato compartido. */
async function fetchHealth() {
  const res = await fetch('/api/v1/health/live');
  if (!res.ok) throw new Error('API no disponible');
  return healthSchema.parse(await res.json());
}

export function App() {
  const { data, isError, isPending } = useQuery({ queryKey: ['health'], queryFn: fetchHealth });
  return (
    <main
      style={{
        fontFamily: 'var(--font-body)',
        background: 'var(--bg)',
        color: 'var(--ink)',
        minHeight: '100dvh',
        padding: 'var(--space-6)',
      }}
    >
      <h1 style={{ fontFamily: 'var(--font-display)' }}>Panel administrativo</h1>
      <p role="status">
        {isPending ? 'Conectando…' : isError ? 'Sin conexión con la API' : `API: ${data.status}`}
      </p>
    </main>
  );
}
