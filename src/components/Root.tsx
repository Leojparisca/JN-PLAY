/**
 * Componente raíz de JN PLAY - versión simplificada para testing jsdom
 * 
 * Renderiza el contenido principal sin estructura html completa
 * para evitar conflictos en el entorno jsdom de Vitest.
 */
export const Root = () => {
  return (
    <main className="jn-play-welcome">
      <header className="jn-play-header">
        <h1 className="jn-play-title">JN PLAY</h1>
        <p className="jn-play-subtitle">Gestión de equipos de alabanza</p>
      </header>

      <section className="jn-play-features">
        <ul>
          <li>
            <h3>Organización</h3>
            <p>Gestión de miembros, servicios y repertorio</p>
          </li>
          <li>
            <h3>Acceso móvil</h3>
            <p>Aplicación instalable en dispositivos</p>
          </li>
          <li>
            <h3>Identidad visual</h3>
            <p>Diseño inspirado en el estilo editorial suizo</p>
          </li>
        </ul>
      </section>

      <footer className="jn-play-footer">
        <p>JN PLAY v1.0.0 · Aplicación web progresiva</p>
      </footer>
    </main>
  );
};