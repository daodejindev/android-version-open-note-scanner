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
    "revision": "83df39ecb2d204902d392aec6e535e11"
  }, {
    "url": "pwa-512x512.png",
    "revision": "08c20e4c5d95caf9292bccf94c71734b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "d4a9dee6c7e1b5010c8690de87eebdf4"
  }, {
    "url": "index.html",
    "revision": "9795bbb5512c4e16395686a1e9644bee"
  }, {
    "url": "icon.svg",
    "revision": "ba0ca1db1687b1faf7b88d5a7ec51cd2"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "1abbe087310fec4f8051e33099698149"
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
    "url": "assets/index-CIttnglz.css",
    "revision": null
  }, {
    "url": "assets/index-C4fWdVRJ.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "1abbe087310fec4f8051e33099698149"
  }, {
    "url": "icon.svg",
    "revision": "ba0ca1db1687b1faf7b88d5a7ec51cd2"
  }, {
    "url": "pwa-192x192.png",
    "revision": "d4a9dee6c7e1b5010c8690de87eebdf4"
  }, {
    "url": "pwa-512x512.png",
    "revision": "08c20e4c5d95caf9292bccf94c71734b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "83df39ecb2d204902d392aec6e535e11"
  }, {
    "url": "templates/a4-with-2-pages.pdf",
    "revision": "18e3145aed00b2e43dd923eaa87907e6"
  }, {
    "url": "manifest.webmanifest",
    "revision": "bb40fd5b707ad5aee9b008890cf2facd"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));

}));
