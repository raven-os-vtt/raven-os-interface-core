// RAVEN//OS v0.1.0 — illustrative Foundry v12 SCRIPT macro
// Requires enabled raven-os-interface-core module. No game-state mutations.
if (!game.modules.get('raven-os-interface-core')?.active) {
  ui.notifications.warn('Enable RAVEN//OS Interface Core to use this visual demo.');
} else {
  const content = `
    <section class="raven-ui" data-raven-theme="hq">
      <header class="rv-head">
        <div class="rv-kicker">ENCRYPTED OPERATIONS // NIGHT CITY 2045</div>
        <div class="rv-title">RAVEN//OS</div>
        <div class="rv-subtitle"><span class="rv-status">SYSTEM ONLINE</span> // DEMONSTRATION</div>
      </header>
      <div class="rv-grid">
        <div class="rv-panel"><div class="rv-label">CREW HQ</div><div class="rv-value">ACTIVE</div></div>
        <div class="rv-panel"><div class="rv-label">SECURITY</div><div class="rv-value">03</div></div>
        <div class="rv-panel"><div class="rv-label">NETWORK</div><div class="rv-value">SECURE</div></div>
      </div>
      <div class="rv-panel">
        <div class="rv-section">// OPERATIONS FEED</div>
        <div class="rv-terminal">&gt; USER AUTHORIZED<br>&gt; INTERFACE INITIALIZED</div>
        <div style="margin-top:12px"><button type="button" class="rv-action" data-action="glitch">TEST GLITCH</button></div>
      </div>
    </section>`;
  new Dialog({
    title: 'RAVEN//OS — Demo',
    content,
    buttons: {close: {label: 'Close'}},
    render: (html) => {
      html.find('[data-action="glitch"]').on('click', () => {
        const header = html.find('.rv-head')[0];
        if (!header) return;
        header.classList.remove('rv-glitch-once');
        void header.offsetWidth;
        header.classList.add('rv-glitch-once');
      });
    }
  }, {width: 550}).render(true);
}
