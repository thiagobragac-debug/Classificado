export const ESTILOS = `
  /* ── Configurações Premium – estilos locais ── */
  .cfg-layout { display: flex; gap: 0; align-items: flex-start; }

  /* Sidebar tabs */
  .cfg-tabs {
    display: flex; flex-direction: column; gap: 10px;
    min-width: 240px; padding-right: 32px;
    border-right: 1px solid var(--adm-border);
  }
  .cfg-tab {
    display: flex; align-items: center; gap: 12px;
    padding: 14px 16px; border-radius: var(--adm-r-md);
    font-size: .875rem; font-weight: 500; color: var(--adm-text-muted);
    background: none; border: none; cursor: pointer; text-align: left;
    transition: all 200ms ease; position: relative;
  }
  .cfg-tab:hover { background: var(--adm-surface-2); color: var(--adm-text); }
  .cfg-tab--active {
    background: var(--adm-accent-pale); color: var(--adm-accent-dark);
    font-weight: 600;
  }
  .cfg-tab--active::before {
    content: ''; position: absolute; left: 0; top: 20%; bottom: 20%;
    width: 3px; background: var(--adm-accent); border-radius: 0 3px 3px 0;
  }
  .cfg-tab-icon { font-size: 1rem; flex-shrink: 0; }

  /* Form panel */
  .cfg-panel { flex: 1; min-width: 0; padding-left: 36px; }
  @media (max-width: 768px) {
    .cfg-layout { flex-direction: column; align-items: stretch; }
    .cfg-tabs {
      flex-direction: row; flex-wrap: wrap; gap: 6px; min-width: 0;
      padding: 0 0 16px; margin-bottom: 20px;
      border-right: none; border-bottom: 1px solid var(--adm-border);
    }
    .cfg-tab { padding: 10px 12px; }
    .cfg-panel { padding-left: 0; }
    .cfg-row-2col { flex-wrap: wrap; }
  }
  .cfg-section-title {
    font-family: var(--font-display); font-size: 1rem; font-weight: 700;
    color: var(--adm-text); margin-bottom: 20px;
    display: flex; align-items: center; gap: 8px;
  }
  .cfg-section-title::after {
    content: ''; flex: 1; height: 1px; background: var(--adm-border);
  }

  /* Fields */
  .cfg-fields { display: flex; flex-direction: column; gap: 22px; }
  .cfg-field { display: flex; flex-direction: column; gap: 6px; }
  .cfg-label { font-size: .8rem; font-weight: 600; color: var(--adm-text); letter-spacing: .01em; }
  .cfg-hint { font-size: .75rem; color: var(--adm-text-muted); margin: -2px 0 4px; }

  /* Color picker composto */
  .cfg-color-row { display: flex; align-items: center; gap: 12px; }
  .cfg-color-picker {
    width: 44px; height: 44px; border-radius: var(--adm-r-md);
    border: 2px solid var(--adm-border); cursor: pointer;
    padding: 2px; background: none; flex-shrink: 0;
    transition: border-color 200ms;
  }
  .cfg-color-picker:hover { border-color: var(--adm-accent); }
  .cfg-color-hex {
    flex: 1; font-family: 'Courier New', monospace;
    font-size: .875rem; text-transform: uppercase;
    letter-spacing: .05em;
  }
  .cfg-color-preview {
    width: 44px; height: 44px; border-radius: var(--adm-r-md);
    border: 1px solid var(--adm-border); flex-shrink: 0;
    transition: background-color 300ms ease;
  }

  /* Logo preview */
  .cfg-logo-row { display: flex; align-items: center; gap: 16px; }
  .cfg-logo-preview {
    width: 80px; height: 44px; border-radius: var(--adm-r-md);
    border: 1px solid var(--adm-border); background: var(--adm-surface-2);
    display: flex; align-items: center; justify-content: center;
    overflow: hidden; flex-shrink: 0; font-size: .65rem;
    color: var(--adm-text-light); text-align: center;
  }
  .cfg-logo-preview img { max-width: 100%; max-height: 100%; object-fit: contain; }

  /* Password field */
  .cfg-password-wrap { position: relative; }
  .cfg-password-input { padding-right: 44px !important; }
  .cfg-password-toggle {
    position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
    background: none; border: none; cursor: pointer;
    color: var(--adm-text-light); display: flex; align-items: center;
    transition: color 200ms;
  }
  .cfg-password-toggle:hover { color: var(--adm-text); }

  /* Toggle switch */
  .cfg-toggle-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 16px; padding: 14px 16px;
    background: var(--adm-surface-2); border-radius: var(--adm-r-md);
    border: 1px solid var(--adm-border);
  }
  .cfg-toggle-info { display: flex; flex-direction: column; gap: 2px; }
  .cfg-toggle-label { font-size: .875rem; font-weight: 600; color: var(--adm-text); }
  .cfg-toggle-desc { font-size: .75rem; color: var(--adm-text-muted); }
  .cfg-toggle {
    width: 48px; height: 26px; border-radius: 13px;
    background: var(--adm-surface-3); border: none; cursor: pointer;
    position: relative; flex-shrink: 0;
    transition: background 250ms ease;
  }
  .cfg-toggle--on { background: var(--adm-accent); }
  .cfg-toggle-thumb {
    position: absolute; left: 3px; top: 3px;
    width: 20px; height: 20px; border-radius: 50%;
    background: white; box-shadow: 0 1px 4px rgba(0,0,0,.2);
    transition: transform 250ms ease;
  }
  .cfg-toggle--on .cfg-toggle-thumb { transform: translateX(22px); }

  /* Info box */
  .cfg-info-box {
    padding: 14px 16px; border-radius: var(--adm-r-md);
    background: var(--adm-accent-pale);
    border-left: 3px solid var(--adm-accent);
  }
  .cfg-info-box h4 { font-size: .875rem; font-weight: 700; color: var(--adm-text); margin-bottom: 4px; }
  .cfg-info-box p { font-size: .8rem; color: var(--adm-text-muted); margin: 0; line-height: 1.5; }

  /* Gateway section divider */
  .cfg-gateway-block {
    padding: 20px; border-radius: var(--adm-r-lg);
    border: 1px solid var(--adm-border); background: var(--adm-bg);
    display: flex; flex-direction: column; gap: 16px;
  }
  .cfg-gateway-header {
    display: flex; align-items: center; gap: 10px;
    font-weight: 700; font-size: .9rem; color: var(--adm-text);
    padding-bottom: 12px; border-bottom: 1px solid var(--adm-border);
  }
  .cfg-gateway-badge {
    font-size: .65rem; font-weight: 700; padding: 2px 8px;
    border-radius: var(--adm-r-full); text-transform: uppercase; letter-spacing: .05em;
  }
  .cfg-gateway-badge--stripe { background: #635BFF22; color: #635BFF; }
  .cfg-gateway-badge--mp { background: #009EE322; color: #009EE3; }
  .cfg-gateway-badge--pagarme { background: #03A87C22; color: #03A87C; }
  .cfg-gateway-status { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; font-weight: 600; }
  .cfg-gateway-status--ok { color: #10b981; }
  .cfg-gateway-status--missing { color: #ef4444; }
  .cfg-gw-info-box { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 10px; padding: 14px 16px; font-size: 0.8rem; color: #166534; }
  .cfg-gw-info-box strong { display: block; margin-bottom: 4px; }

  /* Save bar */
  .cfg-save-bar {
    margin-top: 32px; padding-top: 20px;
    border-top: 1px solid var(--adm-border);
    display: flex; align-items: center; gap: 12px;
  }

  /* Loading skeleton */
  .cfg-skeleton { display: flex; flex-direction: column; gap: 20px; padding-left: 36px; flex: 1; }
  .cfg-skel-line {
    height: 44px; border-radius: var(--adm-r-md);
    background: linear-gradient(90deg, var(--adm-surface-2) 25%, var(--adm-surface-3) 50%, var(--adm-surface-2) 75%);
    background-size: 200% 100%;
    animation: skel-shine 1.4s infinite;
  }
  .cfg-skel-line--short { height: 16px; width: 40%; }
  @keyframes skel-shine {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }
`
