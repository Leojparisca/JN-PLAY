interface PlaceholderPageProps {
  title: string;
  description: string;
}

export const PlaceholderPage = ({ title, description }: PlaceholderPageProps) => {
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">JN PLAY · Próximas entregas</p>
          <h1>{title}</h1>
        </div>
      </header>

      <section className="panel-card">
        <div className="alert-azul form-alert">
          <strong>Módulo en desarrollo</strong>
          <p>{description}</p>
        </div>
        <p className="field-help">
          En la Fase 3.1 está habilitado únicamente el contexto local de equipo y la Biblioteca de
          Canciones con arreglos y transposición.
        </p>
      </section>
    </div>
  );
};
