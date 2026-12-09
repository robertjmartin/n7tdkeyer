/* N7TD Logger — effect values.
 *
 * An action changes state and returns what the shell must do next. Actions
 * never import a renderer; they name a container, a focus target or a toast,
 * and ui/shell/effects.js runs it. Keeping effects as plain data is also what
 * lets the actions be tested in Node with no DOM.
 */

export function render() {
  return { type: 'render', containers: Array.prototype.slice.call(arguments) };
}

export function toast(message) {
  return { type: 'toast', message: message };
}

export function focus(target) {
  return { type: 'focus', target: target };
}

export function persist() {
  return { type: 'persist' };
}
