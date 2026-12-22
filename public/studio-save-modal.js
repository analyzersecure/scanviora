(() => {
  'use strict';
  if (window.studioAskTemplateName) return;

  window.studioAskTemplateName = function studioAskTemplateName(initialName) {
    return new Promise(resolve => {
      const previousFocus = document.activeElement;
      const backdrop = document.createElement('div');
      backdrop.className = 'studio-save-backdrop';
      backdrop.dataset.studioSaveModal = 'true';

      const dialog = document.createElement('section');
      dialog.className = 'studio-save-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'studioSaveTitle');
      dialog.setAttribute('aria-describedby', 'studioSaveDescription');

      const head = document.createElement('div');
      head.className = 'studio-save-head';
      const heading = document.createElement('div');
      const kicker = document.createElement('span');
      kicker.className = 'studio-save-kicker';
      kicker.textContent = 'SCANVIORA AI · МОИ ШАБЛОНЫ';
      const title = document.createElement('h2');
      title.id = 'studioSaveTitle';
      title.textContent = 'Сохранить шаблон';
      const description = document.createElement('p');
      description.id = 'studioSaveDescription';
      description.textContent = 'Дайте шаблону понятное название для повторного использования.';
      heading.append(kicker, title, description);
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'studio-save-close';
      close.setAttribute('aria-label', 'Закрыть');
      close.textContent = '×';
      head.append(heading, close);

      const type = document.createElement('span');
      type.className = 'studio-save-type';
      type.textContent = 'DPP · ЧЕРНОВИК ШАБЛОНА';

      const form = document.createElement('form');
      form.className = 'studio-save-form';
      form.noValidate = true;
      const label = document.createElement('label');
      label.htmlFor = 'studioSaveName';
      label.textContent = 'Название шаблона';
      const input = document.createElement('input');
      input.id = 'studioSaveName';
      input.className = 'studio-save-input';
      input.maxLength = 100;
      input.required = true;
      input.autocomplete = 'off';
      input.spellcheck = true;
      input.placeholder = 'Например, DPP · JobFlow · Стандартный';
      const help = document.createElement('p');
      help.className = 'studio-save-help';
      help.textContent = 'Сохранятся юридический текст и настройки шаблона. Персональные данные сотрудника не включаются.';
      const error = document.createElement('p');
      error.className = 'studio-save-error';
      error.setAttribute('role', 'alert');
      error.setAttribute('aria-live', 'polite');
      const actions = document.createElement('div');
      actions.className = 'studio-save-actions';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'studio-save-cancel';
      cancel.textContent = 'Отмена';
      const confirm = document.createElement('button');
      confirm.type = 'submit';
      confirm.className = 'studio-save-confirm';
      confirm.textContent = 'Сохранить шаблон';
      actions.append(cancel, confirm);
      form.append(label, input, help, error, actions);
      dialog.append(head, type, form);
      backdrop.append(dialog);

      let settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
        resolve(value);
      }
      function onKeyDown(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(null);
          return;
        }
        if (event.key !== 'Tab') return;
        const focusable = [close, input, cancel, confirm];
        const current = focusable.indexOf(document.activeElement);
        if (event.shiftKey && current <= 0) {
          event.preventDefault();
          confirm.focus();
        } else if (!event.shiftKey && current === focusable.length - 1) {
          event.preventDefault();
          close.focus();
        }
      }
      form.addEventListener('submit', event => {
        event.preventDefault();
        const name = input.value.trim().replace(/\s+/g, ' ');
        if (name.length < 2) {
          error.textContent = 'Введите название длиной не менее 2 символов.';
          input.focus();
          return;
        }
        if (name.length > 100) {
          error.textContent = 'Название не должно превышать 100 символов.';
          input.focus();
          return;
        }
        finish(name);
      });
      input.addEventListener('input', () => {
        if (error.textContent) error.textContent = '';
      });
      close.addEventListener('click', () => finish(null));
      cancel.addEventListener('click', () => finish(null));
      backdrop.addEventListener('mousedown', event => {
        if (event.target === backdrop) finish(null);
      });
      document.addEventListener('keydown', onKeyDown, true);
      input.value = String(initialName || 'DPP · новый шаблон')
        .replace(/\s*·\s*копия\s*$/iu, '')
        .slice(0, 100);
      document.body.append(backdrop);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    });
  };
})();
