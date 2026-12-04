/**
 * @file
 * Uploads files to the Bunny videos of media items, over TUS.
 *
 * A reusable API with no user interface: the upload page and other modules'
 * forms build on it. Create the media item with its source field set to
 * \Drupal\bunny_stream\BunnyStreamSourceInterface::PENDING_UPLOAD first, which
 * creates the Bunny video when the media is saved, then upload the file to it:
 *
 * @code
 * const { promise, abort } = Drupal.bunnyStream.upload(file, {
 *   signatureUrl: Drupal.url(`media/${mediaId}/upload/signature`),
 *   onProgress: (sent, total) => { ... },
 * });
 * await promise;
 * @endcode
 *
 * @see https://bunny.net/docs/stream/tus-resumable-uploads
 * @see \Drupal\bunny_stream\Controller\UploadController::signature()
 */
((Drupal, tus) => {
  /**
   * How long to wait before each retry of a failed request, in milliseconds.
   */
  const RETRY_DELAYS = [0, 3000, 5000, 10000, 20000, 60000];

  let csrfToken = null;

  /**
   * Fetches the CSRF token for the signature requests, once per page.
   *
   * @return {Promise<string>}
   *   The token.
   */
  const getCsrfToken = () => {
    if (!csrfToken) {
      csrfToken = fetch(Drupal.url('session/token'), {
        credentials: 'same-origin',
      }).then((response) => {
        if (!response.ok) {
          throw new Error(`CSRF token request failed: ${response.status}`);
        }
        return response.text();
      });
      // Fetch it again next time if it failed.
      csrfToken.catch(() => {
        csrfToken = null;
      });
    }
    return csrfToken;
  };

  /**
   * Requests a TUS upload signature from Drupal.
   *
   * @param {string} url
   *   The signature URL.
   *
   * @return {Promise<object>}
   *   The endpoint, library and video IDs, expiry, signature and title.
   */
  const getSignature = async (url) => {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-CSRF-Token': await getCsrfToken(),
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Signature request failed: ${response.status}`);
    }
    return response.json();
  };

  /**
   * Whether tus-js-client retries a failed request by default.
   *
   * The same decision as tus-js-client's own: anything but a client error,
   * apart from a conflict or a lock, while the browser is online.
   *
   * @param {Error} error
   *   The error of the failed request.
   *
   * @return {boolean}
   *   TRUE to retry.
   */
  const shouldRetry = (error) => {
    const status = error.originalResponse
      ? error.originalResponse.getStatus()
      : 0;
    const clientError = status >= 400 && status < 500;
    return (
      (!clientError || status === 409 || status === 423) &&
      navigator.onLine !== false
    );
  };

  /**
   * Creates the error an aborted upload rejects with.
   *
   * @return {Error}
   *   An error named "AbortError".
   */
  const abortError = () => {
    const error = new Error('The upload was aborted.');
    error.name = 'AbortError';
    return error;
  };

  /**
   * The Bunny Stream API.
   *
   * @namespace
   */
  Drupal.bunnyStream = Drupal.bunnyStream || {};

  /**
   * Whether the browser can upload videos.
   *
   * @return {boolean}
   *   TRUE if TUS uploads work in this browser.
   */
  Drupal.bunnyStream.isSupported = () => Boolean(tus && tus.isSupported);

  /**
   * Uploads a file to the Bunny video of a media item.
   *
   * Resumes an earlier, interrupted upload of the same file to the same
   * video, and retries failed requests.
   *
   * @param {File} file
   *   The video file.
   * @param {object} options
   *   The upload options.
   * @param {string} options.signatureUrl
   *   The media item's signature URL: the bunny_stream.media_upload_signature
   *   route. The user needs update access to the media.
   * @param {function(number, number): void} [options.onProgress]
   *   Called with the bytes sent and the total.
   * @param {function(Error, number): void} [options.onRetry]
   *   Called with the error and the number of retries so far before a failed
   *   request is retried.
   *
   * @return {{promise: Promise<void>, abort: function(): void}}
   *   The promise settles when the upload ends: it resolves once Bunny has the
   *   whole file, and rejects if the upload fails or is aborted. An error with
   *   the "stage" property "signature" means the upload could not be started;
   *   an aborted upload rejects with an error named "AbortError". abort()
   *   pauses the upload and keeps the partial upload for resuming.
   */
  Drupal.bunnyStream.upload = (file, options) => {
    const { signatureUrl, onProgress, onRetry } = options;
    let upload = null;
    let aborted = false;
    let rejectUpload = null;

    const promise = new Promise((resolve, reject) => {
      rejectUpload = reject;

      const start = async () => {
        let signature;
        try {
          signature = await getSignature(signatureUrl);
        } catch (error) {
          error.stage = 'signature';
          throw error;
        }
        if (aborted) {
          return;
        }

        upload = new tus.Upload(file, {
          endpoint: signature.endpoint,
          retryDelays: RETRY_DELAYS,
          headers: {
            AuthorizationSignature: signature.signature,
            AuthorizationExpire: String(signature.expire),
            VideoId: signature.videoId,
            LibraryId: String(signature.libraryId),
          },
          metadata: {
            filetype: file.type,
            title: signature.title,
          },
          // Tie resumable uploads to the Bunny video, so the same file
          // uploaded to another media starts a new upload.
          fingerprint: () =>
            Promise.resolve(
              [
                'bunny-stream',
                signature.videoId,
                file.name,
                file.size,
                file.lastModified,
              ].join('-'),
            ),
          removeFingerprintOnSuccess: true,
          onProgress: (bytesSent, bytesTotal) => {
            if (onProgress) {
              onProgress(bytesSent, bytesTotal);
            }
          },
          onShouldRetry: (error, retryAttempt) => {
            const retry = shouldRetry(error);
            if (retry && onRetry) {
              onRetry(error, retryAttempt);
            }
            return retry;
          },
          onError: (error) => {
            upload = null;
            reject(error);
          },
          onSuccess: () => {
            upload = null;
            resolve();
          },
        });

        const previousUploads = await upload.findPreviousUploads();
        if (aborted) {
          return;
        }
        if (previousUploads.length) {
          upload.resumeFromPreviousUpload(previousUploads[0]);
        }
        upload.start();
      };

      start().catch(reject);
    });

    const abort = () => {
      if (aborted) {
        return;
      }
      aborted = true;
      if (upload) {
        // Keep the partial upload so it can be resumed later.
        upload.abort(false);
        upload = null;
      }
      rejectUpload(abortError());
    };

    return { promise, abort };
  };
})(Drupal, window.tus);
