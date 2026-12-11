import { ReactNode } from 'react';

/**
 * Componente raíz de JN PLAY - versión de prueba para jsdom
 * 
 * Este componente renderiza el contenido principal de la aplicación.
 * En producción, Root debe renderizar el estructura html completa.
 * En testing/Jsdom, solo renderiza el body content para evitar conflictos.
 */
export const Root = ({ children }: { children?: ReactNode }) => {
  return (
    <div className="jn-play-root">
      {/* Pantalla inicial */}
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
    </div>
  );
};