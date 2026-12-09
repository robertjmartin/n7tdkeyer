/* N7TD Logger — boot and storage status.
 *
 * The status slice is small, read by Diagnostics and the save path, and is
 * replaced (never mutated) like the view state.
 */

import { dispatch } from '../store.js';

function set(fields) {
  dispatch(function (state) {
    state.status = Object.assign({}, state.status, fields);
  });
}

export function setBooted(value) { set({ booted: !!value }); }
export function setPersistenceReady(value) { set({ persistenceReady: !!value }); }
export function setStoragePersisted(value) { set({ storagePersisted: value }); }
