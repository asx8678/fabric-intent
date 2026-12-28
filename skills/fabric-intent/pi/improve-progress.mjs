// The widget contains only fixed labels and small counters. Pi handles the
// footer width and its native interrupt binding; never capture Escape here.
export function lookupLine({ used, limit, completed, active, failed, unknown }, width) {
  const counts = `${used}/${limit}`;
  const full = `${completed} completed · ${active} active · ${failed} failed${unknown ? ` · ${unknown} unconfirmed` : ''} · ${counts} lookups`;
  const compact = `${counts}  ${completed} ok  ${active} active  ${failed} failed${unknown ? `  ${unknown} ?` : ''}`;
  const short = `${counts}  ok:${completed} live:${active} err:${failed} ?:${unknown}`;
  return [full, compact, short, counts].find(line => line.length <= width) ?? '';
}

export function progress(ui, key, research) {
  const start = performance.now();
  let stage = 'Checking request', mounted = false, closed = false;
  const render = () => {
    if (closed) return;
    const { used, failed, unknown, limited } = research.snapshot();
    if (!mounted && ui.setWidget && used > 1) {
      mounted = true;
      ui.setWidget(key, () => ({ render: width => [lookupLine(research.snapshot(), width)], invalidate() {} }));
    }
    const seconds = Math.floor((performance.now() - start) / 1000);
    const detail = limited ? ' · limit reached' : mounted ? ''
      : failed ? ' · lookup failed' : unknown ? ' · unconfirmed' : '';
    ui.setStatus(key, `Intent: ${stage}${detail} · ${seconds}s`);
  };
  render();
  const timer = setInterval(render, 1000);
  timer.unref();
  return {
    show(next) {
      // Multiple read events can change counters without changing the stage.
      // In contrast, every token of a draft would only repaint the same text.
      if (stage === next && next === 'Drafting') return;
      stage = next;
      render();
    },
    clear() {
      closed = true;
      clearInterval(timer);
      if (mounted) ui.setWidget(key, undefined);
      ui.setStatus(key, undefined);
    },
  };
}
