<?php

declare(strict_types=1);

namespace Drupal\Tests\bunny_stream\Kernel;

use Drupal\bunny_stream\BunnyStreamSourceInterface;
use Drupal\bunny_stream\Hook\BunnyStreamEntityHooks;
use Drupal\Core\Entity\EntityStorageException;
use Drupal\KernelTests\KernelTestBase;
use Drupal\media\Entity\Media;
use Drupal\Tests\bunny_stream\Traits\ApiFixtureTrait;
use Drupal\Tests\bunny_stream\Traits\BunnyMediaTestTrait;
use Drupal\Tests\bunny_stream\Traits\HttpClientMockTrait;
use GuzzleHttp\Psr7\Response;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests creating a video for upload from code, as the README describes.
 *
 * Saving media whose source field is PENDING_UPLOAD creates its Bunny video.
 */
#[CoversClass(BunnyStreamEntityHooks::class)]
#[Group('bunny_stream')]
#[RunTestsInSeparateProcesses]
final class PendingUploadTest extends KernelTestBase {

  use ApiFixtureTrait;
  use BunnyMediaTestTrait;
  use HttpClientMockTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'bunny_stream',
    'field',
    'file',
    'image',
    'media',
    'system',
    'user',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    // Services keep the client they were created with, so mock it first.
    $this->mockHttpClient();
    $this->setUpBunnyMedia();
  }

  /**
   * Saving creates the video, titled with the media name, and stores its GUID.
   */
  public function testSaveCreatesTheVideo(): void {
    $this->mockHttpClient($this->getFixtureResponse('createVideo'));

    $media = Media::create([
      'bundle' => $this->mediaType->id(),
      'name' => 'Kissa leikkii',
      $this->getSourceFieldName() => BunnyStreamSourceInterface::PENDING_UPLOAD,
    ]);
    $media->save();

    $request = $this->getHttpRequests()[0];
    $this->assertSame('POST', $request->getMethod());
    $this->assertStringEndsWith('/library/' . self::LIBRARY_ID . '/videos', $request->getUri()->getPath());
    $this->assertSame('Kissa leikkii', json_decode((string) $request->getBody(), TRUE, flags: JSON_THROW_ON_ERROR)['title']);

    $media = Media::load($media->id());
    $this->assertNotNull($media);
    $this->assertSame('video-guid', $media->getSource()->getSourceFieldValue($media));
  }

  /**
   * When Bunny refuses, the save throws and nothing is stored.
   */
  public function testBunnyErrorStoresNothing(): void {
    $this->mockHttpClient(new Response(500, body: '{"Message": "Internal error"}'));

    $media = Media::create([
      'bundle' => $this->mediaType->id(),
      'name' => 'Kissa leikkii',
      $this->getSourceFieldName() => BunnyStreamSourceInterface::PENDING_UPLOAD,
    ]);

    try {
      $media->save();
      $this->fail('The media was saved without its Bunny video.');
    }
    catch (EntityStorageException) {
      // Expected.
    }

    $this->assertSame([], Media::loadMultiple());
  }

  /**
   * A library that does not allow uploads gets no video, and nothing is stored.
   */
  public function testUploadsNotAllowedStoresNothing(): void {
    $this->disallowUploads();
    $this->mockHttpClient($this->getFixtureResponse('createVideo'));

    $media = Media::create([
      'bundle' => $this->mediaType->id(),
      'name' => 'Kissa leikkii',
      $this->getSourceFieldName() => BunnyStreamSourceInterface::PENDING_UPLOAD,
    ]);

    try {
      $media->save();
      $this->fail('The media was saved although the library does not allow uploads.');
    }
    catch (EntityStorageException) {
      // Expected.
    }

    $this->assertSame([], $this->getHttpRequests(), 'Bunny was not asked to create a video.');
    $this->assertSame([], Media::loadMultiple());
  }

}
