/**
 * @file
 * The upload page's form for the video file of a media item.
 *
 * The file goes directly to Bunny Stream; the upload itself is done by
 * Drupal.bunnyStream.upload().
 *
 * @see js/bunny-stream-uploader.js
 */
((Drupal, once) => {
  /**
   * Attaches the uploader.
   *
   * @type {Drupal~behavior}
   */
  Drupal.behaviors.bunnyStreamUpload = {
    attach(context) {
      once('bunny-stream-upload', '.bunny-stream-upload', context).forEach(
        (wrapper) => {
          const input = wrapper.querySelector('.bunny-stream-upload__file');
          const progress = wrapper.querySelector(
            '.bunny-stream-upload__progress',
          );
          const cancel = wrapper.querySelector('.bunny-stream-upload__cancel');
          const status = wrapper.querySelector('.bunny-stream-upload__status');
          let upload = null;

          const setStatus = (message, type = 'status') => {
            status.textContent = message;
            status.dataset.type = type;
          };

          const preventUnload = (event) => {
            event.preventDefault();
          };

          const setUploading = (uploading) => {
            input.disabled = uploading;
            cancel.hidden = !uploading;
            progress.hidden = !uploading;
            if (uploading) {
              window.addEventListener('beforeunload', preventUnload);
            } else {
              window.removeEventListener('beforeunload', preventUnload);
            }
          };

          if (!Drupal.bunnyStream.isSupported()) {
            input.disabled = true;
            setStatus(
              Drupal.t('Your browser does not support uploading videos.'),
              'error',
            );
            return;
          }

          cancel.addEventListener('click', () => {
            if (upload) {
              // Keeps the partial upload so it can be resumed later.
              upload.abort();
              upload = null;
            }
            setUploading(false);
            setStatus(
              Drupal.t(
                'Upload paused. Choose the same file again to continue.',
              ),
            );
          });

          input.addEventListener('change', async () => {
            const file = input.files[0];
            if (!file) {
              return;
            }

            setUploading(true);
            progress.value = 0;
            setStatus(Drupal.t('Preparing upload…'));

            const current = Drupal.bunnyStream.upload(file, {
              signatureUrl: wrapper.dataset.signatureUrl,
              onProgress: (bytesUploaded, bytesTotal) => {
                const percentage = Math.floor(
                  (bytesUploaded / bytesTotal) * 100,
                );
                progress.value = percentage;
                setStatus(
                  Drupal.t('Uploading… @percentage%', {
                    '@percentage': percentage,
                  }),
                );
              },
            });
            upload = current;

            try {
              await current.promise;
            } catch (error) {
              // Cancelled: the cancel button has updated the page already.
              if (error.name === 'AbortError') {
                return;
              }
              upload = null;
              setUploading(false);
              setStatus(
                error.stage === 'signature'
                  ? Drupal.t('The upload could not be started. Try again later.')
                  : Drupal.t(
                      'The upload failed. Choose the same file again to continue.',
                    ),
                'error',
              );
              return;
            }

            upload = null;
            setUploading(false);
            input.hidden = true;
            status.textContent = '';
            const message = document.createElement('p');
            message.textContent = Drupal.t(
              'Upload complete. Bunny Stream is now processing the video.',
            );
            const link = document.createElement('a');
            link.href = wrapper.dataset.mediaUrl;
            link.textContent = Drupal.t('Back to the media');
            status.append(message, link);
            status.dataset.type = 'status';
          });
        },
      );
    },
  };
})(Drupal, once);
