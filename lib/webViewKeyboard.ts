export const WEBVIEW_KEYBOARD_AWARE_JS = `
  document.addEventListener('focusin', function (event) {
    var field = event.target;
    if (field.matches('input,textarea,select,[contenteditable=true]')) {
      setTimeout(function () {
        if (field === document.activeElement) field.scrollIntoView({block:'nearest'});
      }, 300);
    }
  });
  true;
`;
