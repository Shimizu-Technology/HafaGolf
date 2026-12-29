import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const STEPS = [1, 0.88, 0.76, 0.66, 0.58, 0.5];
const SMALLEST = 17;

/** A one-name field that shrinks and wraps its text, so the whole name always shows. */
export function FitField({ id, value, placeholder, maxLength, fontKey, onChange }: {
  id: string;
  value: string;
  placeholder: string;
  maxLength: number;
  /** Changes when the typeface does, so the text is measured again. */
  fontKey: string;
  onChange: (value: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);

  const fit = useCallback(() => {
    const el = field.current;
    const copy = mirror.current;
    if (!el || !copy) return;
    el.style.fontSize = '';
    el.style.height = '';
    const base = parseFloat(getComputedStyle(el).fontSize) || 28;
    const room = el.clientHeight;
    let size = base;
    copy.style.overflowWrap = 'normal';
    for (const step of STEPS) {
      size = Math.max(SMALLEST, base * step);
      copy.style.fontSize = `${size}px`;
      if (copy.scrollHeight <= room && copy.scrollWidth <= copy.clientWidth) break;
    }
    copy.style.overflowWrap = 'anywhere';
    el.style.fontSize = `${size}px`;
    // Sixty wide letters on the smallest phone still need more than two lines, so the field grows.
    if (copy.scrollHeight > room) el.style.height = `${copy.scrollHeight + el.offsetHeight - room}px`;
    el.style.paddingTop = `${Math.max(0, (room - copy.scrollHeight) / 2)}px`;
  }, []);

  useLayoutEffect(fit, [fit, value, placeholder, fontKey]);
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => live && fit());
    document.fonts?.addEventListener?.('loadingdone', fit);
    window.addEventListener('resize', fit);
    return () => {
      live = false;
      document.fonts?.removeEventListener?.('loadingdone', fit);
      window.removeEventListener('resize', fit);
    };
  }, [fit]);

  return (
    <div className="ph-field ph-no-capture">
      <textarea
        ref={field}
        id={id}
        rows={1}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        onChange={(event) => onChange(event.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        onBlur={(event) => { event.currentTarget.scrollTop = 0; }}
      />
      <div ref={mirror} className="ph-field-copy" aria-hidden="true">{value || placeholder}</div>
      {value.length >= maxLength - 10 && <p className="ph-field-room" role="status">{value.length} of {maxLength} letters</p>}
    </div>
  );
}
