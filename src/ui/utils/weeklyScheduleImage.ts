import { detectVestimentaColors } from '../../domain/vestimentaColors';
import { WeeklyScheduleExportItem } from '../../domain/weeklyScheduleExport';

export interface WeeklyScheduleImageInput {
  teamName: string;
  weekRangeLabel: string;
  motto?: string;
  items: ReadonlyArray<WeeklyScheduleExportItem>;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length === 0 || !words[0]) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function bucketRole(funcion: string): 'talkback' | 'dirige' | 'coro' | 'other' {
  const lower = funcion.trim().toLowerCase();
  if (lower.includes('talkback')) return 'talkback';
  if (lower === 'dirige' || lower.startsWith('dirige ') || lower.includes('director de alabanza')) {
    return 'dirige';
  }
  if (lower.includes('coro') || lower.includes('voces')) return 'coro';
  return 'other';
}

export function renderWeeklyScheduleCanvas(
  input: WeeklyScheduleImageInput,
): HTMLCanvasElement {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Fondo editorial blanco JN PLAY
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Encabezado negro suizo
  const headerHeight = input.motto?.trim() ? 235 : 190;
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, width, headerHeight);

  // Franja azul JN PLAY (#004DA8)
  ctx.fillStyle = '#004DA8';
  ctx.fillRect(0, headerHeight - 8, width, 8);

  // Marca y equipo
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px "Instrument Sans", "Segoe UI", Arial, sans-serif';
  ctx.fillText(`JN PLAY · ${input.teamName.toUpperCase()}`, 64, 62);

  // Título principal
  ctx.font = '700 46px "Red Hat Text", "Segoe UI", Arial, sans-serif';
  ctx.fillText('CRONOGRAMA DE LA SEMANA', 64, 122);

  // Rango de semana
  ctx.fillStyle = '#C6C6CB';
  ctx.font = '500 24px "Red Hat Mono", Consolas, monospace';
  ctx.fillText(input.weekRangeLabel, 64, 162);

  if (input.motto?.trim()) {
    ctx.fillStyle = '#81AAFF';
    ctx.font = 'italic 500 24px "Instrument Sans", "Segoe UI", Arial, sans-serif';
    const mottoLines = wrapLines(ctx, `“${input.motto.trim()}”`, width - 128).slice(0, 2);
    mottoLines.forEach((line, i) => {
      ctx.fillText(line, 64, 202 + i * 28);
    });
  }

  let cursorY = headerHeight + 36;
  const cardX = 56;
  const cardW = width - 112;
  const maxContentY = height - 80;

  if (input.items.length === 0) {
    ctx.fillStyle = '#76777C';
    ctx.font = '500 28px "Instrument Sans", "Segoe UI", Arial, sans-serif';
    ctx.fillText('Sin servicios programados para esta semana.', 64, cursorY + 40);
  }

  for (const item of input.items) {
    if (cursorY > maxContentY - 120) break;

    const active = item.assignments.filter(
      (a) => a.assignment.estado !== 'cancelada_admin' && a.assignment.estado !== 'rechazada',
    );
    const talkback = active
      .filter((a) => bucketRole(a.assignment.funcion_musical) === 'talkback')
      .map((a) => a.member.user.nombre);
    const dirige = active
      .filter((a) => bucketRole(a.assignment.funcion_musical) === 'dirige')
      .map((a) => a.member.user.nombre);
    const coro = active
      .filter((a) => bucketRole(a.assignment.funcion_musical) === 'coro')
      .map((a) => a.member.user.nombre);
    const others = active.filter((a) => bucketRole(a.assignment.funcion_musical) === 'other');

    const lines: Array<{ text: string; kind: 'role' | 'song' | 'uniform'; colors?: string[] }> = [];
    if (talkback.length > 0) {
      lines.push({ text: `Director de Talkback: ${talkback.join(', ')}`, kind: 'role' });
    }
    if (dirige.length > 0) {
      lines.push({ text: `Dirige: ${dirige.join(', ')}`, kind: 'role' });
    }
    if (coro.length > 0) {
      lines.push({ text: `Coro: ${coro.join(', ')}`, kind: 'role' });
    }
    for (const extra of others.slice(0, 4)) {
      lines.push({
        text: `${extra.assignment.funcion_musical}: ${extra.member.user.nombre}`,
        kind: 'role',
      });
    }
    for (const song of item.songs.slice(0, 6)) {
      lines.push({ text: `♪  ${song}`, kind: 'song' });
    }
    const mujeres = item.service.vestimenta?.mujeres?.trim();
    const hombres = item.service.vestimenta?.hombres?.trim();
    if (mujeres) {
      lines.push({
        text: `Mujeres: ${mujeres}`,
        kind: 'uniform',
        colors: detectVestimentaColors(mujeres).map((c) => c.hex),
      });
    }
    if (hombres) {
      lines.push({
        text: `Hombres: ${hombres}`,
        kind: 'uniform',
        colors: detectVestimentaColors(hombres).map((c) => c.hex),
      });
    }

    const cardH = Math.min(maxContentY - cursorY, 108 + lines.length * 36 + 18);

    // Tarjeta limpia
    drawRoundedRect(ctx, cardX, cursorY, cardW, cardH, 18);
    ctx.fillStyle = '#F7F8FA';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#E2E2E7';
    ctx.stroke();

    // Título del servicio + fecha/hora
    ctx.fillStyle = '#050505';
    ctx.font = '700 30px "Red Hat Text", "Segoe UI", Arial, sans-serif';
    ctx.fillText(item.service.titulo.toUpperCase(), cardX + 28, cursorY + 46);

    ctx.fillStyle = '#004DA8';
    ctx.font = '600 22px "Red Hat Mono", Consolas, monospace';
    ctx.fillText(
      `${item.service.fecha} · ${item.service.hora_inicio}`,
      cardX + 28,
      cursorY + 80,
    );

    let lineY = cursorY + 122;
    for (const row of lines) {
      if (lineY > cursorY + cardH - 18) break;
      ctx.font =
        row.kind === 'song'
          ? '600 23px "Instrument Sans", "Segoe UI", Arial, sans-serif'
          : '500 23px "Instrument Sans", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = row.kind === 'song' ? '#004DA8' : '#050505';
      ctx.fillText(row.text, cardX + 28, lineY);

      if (row.colors && row.colors.length > 0) {
        const textWidth = ctx.measureText(row.text).width;
        row.colors.slice(0, 4).forEach((hex, idx) => {
          const cx = cardX + 28 + textWidth + 22 + idx * 24;
          if (cx < cardX + cardW - 24) {
            ctx.beginPath();
            ctx.arc(cx, lineY - 7, 8, 0, Math.PI * 2);
            ctx.fillStyle = hex;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#45474B';
            ctx.stroke();
          }
        });
      }
      lineY += 36;
    }

    cursorY += cardH + 24;
  }

  // Pie de página
  ctx.fillStyle = '#76777C';
  ctx.font = '500 20px "Instrument Sans", "Segoe UI", Arial, sans-serif';
  ctx.fillText('Generado sin conexión con JN PLAY', 64, height - 34);

  return canvas;
}

export async function exportWeeklySchedulePngBlob(
  input: WeeklyScheduleImageInput,
): Promise<Blob> {
  const canvas = renderWeeklyScheduleCanvas(input);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('No se pudo generar la imagen PNG del cronograma.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export async function downloadOrShareWeeklyScheduleImage(
  input: WeeklyScheduleImageInput,
  filename = 'cronograma-semanal-jnplay.png',
): Promise<'shared' | 'downloaded'> {
  const blob = await exportWeeklySchedulePngBlob(input);
  const file = typeof File !== 'undefined' ? new File([blob], filename, { type: 'image/png' }) : null;

  if (
    file &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({
      files: [file],
      title: `Cronograma de la semana · ${input.teamName}`,
    });
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
