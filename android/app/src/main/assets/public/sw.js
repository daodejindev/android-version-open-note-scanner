/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-7e5eb42b'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "ad6ec0753733c8cb81c9bb400dd076da"
  }, {
    "url": "pwa-512x512.png",
    "revision": "01e69abb0b031cd65158f9a3fefc119b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ce9efa6916cd012c92a75bd834aec8d4"
  }, {
    "url": "index.html",
    "revision": "0073f4bfd09d02a461805027f8b30890"
  }, {
    "url": "icon.svg",
    "revision": "832d99cc299cb5eeec33991bae1c9089"
  }, {
    "url": "favicon.ico",
    "revision": "0a097c318f35170d065d4bd4d3c0c34b"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "daad5784ed6419b6c27f7d9b08bd2ae3"
  }, {
    "url": "templates/a4-with-2-pages.pdf",
    "revision": "18e3145aed00b2e43dd923eaa87907e6"
  }, {
    "url": "assets/workbox-window.prod.es5-BBnX5xw4.js",
    "revision": null
  }, {
    "url": "assets/sample_printed_receipt_1796547699384-BgfNf6tL.jpg",
    "revision": null
  }, {
    "url": "assets/sample_handwritten_note_1796547699795-DBgW9j4P.jpg",
    "revision": null
  }, {
    "url": "assets/opencv-Dv3JZYqo.js",
    "revision": null
  }, {
    "url": "assets/open_scanner_icon_1796666393579-v51mfVTR.jpg",
    "revision": null
  }, {
    "url": "assets/index-BVTzHXld.css",
    "revision": null
  }, {
    "url": "assets/index-B5sGzuBp.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "daad5784ed6419b6c27f7d9b08bd2ae3"
  }, {
    "url": "favicon.ico",
    "revision": "0a097c318f35170d065d4bd4d3c0c34b"
  }, {
    "url": "icon.svg",
    "revision": "832d99cc299cb5eeec33991bae1c9089"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ce9efa6916cd012c92a75bd834aec8d4"
  }, {
    "url": "pwa-512x512.png",
    "revision": "01e69abb0b031cd65158f9a3fefc119b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "ad6ec0753733c8cb81c9bb400dd076da"
  }, {
    "url": "templates/a4-with-2-pages.pdf",
    "revision": "18e3145aed00b2e43dd923eaa87907e6"
  }, {
    "url": "manifest.webmanifest",
    "revision": "a8f8b9d33698cef7d80b6523b0729d92"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));

}));
