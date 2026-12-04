CONTENTS OF THIS FILE
---------------------

* Introduction
* Requirements
* Installation
* Configuration
* Uploading videos from code
* Notices
* Troubleshooting
* Maintainers

# INTRODUCTION

This module integrates the [Bunny.net Stream service](https://bunny.net/stream/)
with the Media module, so that videos hosted in Bunny can be used in Drupal.

The module provides new Media source plugin and some field formatters to embed
the videos or just list the links.

Also support embed private videos of Bunny Stream service.

**WARNING:** This module is not production ready, use it just for test and bug
report please.

# REQUIREMENTS

This module requires Media and BigPipe from Drupal core.

Also, the symfony components Serializer and Property Access on version 6.4
or higher.

Serializer component is required and used by Drupal, but not Property access,
you must require it.

```
$ composer require symfony/property-access
```

# INSTALLATION


* Install as you would normally install a contributed Drupal module. Visit
  https://www.drupal.org/node/1897420 for further information.

The uploader needs the [tus-js-client](https://github.com/tus/tus-js-client)
library. With Composer, we recommend
[Asset Packagist](https://www.drupal.org/docs/develop/using-composer/manage-dependencies#third-party-libraries)
repository.

```
composer require npm-asset/tus-js-client:^4.3
```

Without the local library, the JavaScript is loaded from jsDelivr CDN.

# CONFIGURATION


1. Create one stream library in your [dashboard of bunny.net](https://dash.bunny.net/stream/)

2. Configure the new library Administration > Structure > Bunny Stream Library
   (/admin/structure/bunny_stream_library/add), fill the fields. If the library
   is private, add the "Token Authentication Key" and choose the time to expire
   the security token.

3. Go to Administration > Structure > Media Types and create one new Media type
   selecting "Bunny stream" from the dropdown of "Media source". Select the
   library that was created in step 2.


# UPLOADING VIDEOS FROM CODE

A library that allows uploads ("Allow uploads" in its settings) lets Drupal
create the Bunny video of a media item, and the browser send the file straight
to Bunny Stream over [TUS](https://tus.io/). The file never passes through
Drupal.

## 1. Create the media item

Set the media's source field to
`\Drupal\bunny_stream\BunnyStreamSourceInterface::PENDING_UPLOAD` and save it.
Saving creates a video in Bunny Stream, titled with the media name, and stores
its GUID in the source field. If Bunny Stream refuses, the save throws an
`EntityStorageException` and nothing is stored; the reason is logged in the
`bunny_stream` channel.

```php
use Drupal\bunny_stream\BunnyStreamSourceInterface;
use Drupal\Core\Entity\EntityStorageException;
use Drupal\media\Entity\Media;

$media = Media::create([
  'bundle' => 'video',
  'name' => 'Interview',
  // The media type's source field.
  'field_media_bunny_stream' => BunnyStreamSourceInterface::PENDING_UPLOAD,
]);
try {
  $media->save();
}
catch (EntityStorageException $e) {
  // Bunny Stream could not create the video.
}
```

The video is created only on save, after validation, so forms that are
abandoned leave nothing behind in Bunny.

## 2. Upload the file

Either send the user to the media's upload page, `/media/{media}/upload`
(route `entity.media.bunny_stream_upload`), or upload the file from your own
JavaScript with the `bunny_stream/uploader` library:

```js
if (Drupal.bunnyStream.isSupported()) {
  const { promise, abort } = Drupal.bunnyStream.upload(file, {
    // The media's bunny_stream.media_upload_signature route.
    signatureUrl: Drupal.url(`media/${mediaId}/upload/signature`),
    onProgress: (bytesSent, bytesTotal) => {},
    onRetry: (error, retryAttempt) => {},
  });
  await promise;
}
```

The promise resolves once Bunny Stream has the whole file. It rejects when
the upload fails, with an error whose `stage` is `signature` if the upload
could not be started, or with an error named `AbortError` after `abort()`.
`abort()` keeps the partial upload: uploading the same file to the same video
again resumes it. Failed requests are retried with increasing delays.

The signature route is `POST /media/{media}/upload/signature`. It needs update
access to the media, a library that allows uploads, and the `X-CSRF-Token`
header, which `Drupal.bunnyStream.upload()` sends. The API shows nothing to
the user; build the progress and messages around it.

Bunny Stream encodes the video after the upload. The `Finished` webhook then
updates the media's metadata and thumbnail.

# NOTICES

@todo add some information here.


# TROUBLESHOOTING

@todo add some information here.


# MAINTAINERS

Current maintainers:

* Borja Vicente - https://www.drupal.org/u/nireneko
