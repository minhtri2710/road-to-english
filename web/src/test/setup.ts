import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach } from "vitest";

beforeEach(() => {
  indexedDB = new IDBFactory();
  // Tests start past the first-run welcome; welcome tests remove this key to opt in.
  localStorage.setItem("road-to-english.welcomed", "done");
});

// Browsers never report a cancelled animation's `finished` promise as an unhandled rejection; happy-dom does.
const cancelAnimation = Animation.prototype.cancel;
Animation.prototype.cancel = function () {
  this.finished.catch(() => undefined);
  cancelAnimation.call(this);
};

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
