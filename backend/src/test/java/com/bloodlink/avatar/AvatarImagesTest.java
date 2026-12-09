package com.bloodlink.avatar;

import static com.bloodlink.avatar.AvatarTestImages.decode;
import static com.bloodlink.avatar.AvatarTestImages.gif;
import static com.bloodlink.avatar.AvatarTestImages.jpeg;
import static com.bloodlink.avatar.AvatarTestImages.near;
import static com.bloodlink.avatar.AvatarTestImages.png;
import static com.bloodlink.avatar.AvatarTestImages.transparentPng;
import static com.bloodlink.avatar.AvatarTestImages.withGpsMetadata;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

import com.bloodlink.web.error.InvalidFieldException;

/** The server's own check and re-encoding of an uploaded profile photo (Business Rule 41). */
class AvatarImagesTest {

    @Test
    void aJpegBecomesA256PixelSquareJpeg() {
        byte[] stored = AvatarImages.normalise(jpeg(512, 512, new Color(28, 58, 94)));

        BufferedImage image = decode(stored);
        assertThat(image.getWidth()).isEqualTo(256);
        assertThat(image.getHeight()).isEqualTo(256);
        assertThat(stored[0] & 0xFF).isEqualTo(0xFF);
        assertThat(stored[1] & 0xFF).isEqualTo(0xD8);
        assertThat(near(image.getRGB(128, 128), new Color(28, 58, 94))).isTrue();
    }

    @Test
    void aWidePictureKeepsItsCentreSquare() {
        // 900×300: the centre 300×300 square straddles the red and blue halves, so both survive, in that order.
        byte[] stored = AvatarImages.normalise(png(900, 300, Color.RED, Color.BLUE));

        BufferedImage image = decode(stored);
        assertThat(image.getWidth()).isEqualTo(256);
        assertThat(near(image.getRGB(20, 128), Color.RED)).isTrue();
        assertThat(near(image.getRGB(236, 128), Color.BLUE)).isTrue();
    }

    @Test
    void aSmallPictureIsEnlargedToTheStoredSize() {
        assertThat(decode(AvatarImages.normalise(png(80, 80, Color.GREEN))).getWidth()).isEqualTo(256);
    }

    @Test
    void transparencyBecomesWhiteNotBlack() {
        BufferedImage image = decode(AvatarImages.normalise(transparentPng(300, 300)));

        assertThat(near(image.getRGB(128, 128), Color.WHITE)).isTrue();
    }

    @Test
    void metadataSuchAsAPhonesGpsPositionIsNotKept() {
        byte[] upload = withGpsMetadata(jpeg(400, 400, Color.ORANGE));
        assertThat(new String(upload, StandardCharsets.ISO_8859_1)).contains("GPSLatitude");

        String stored = new String(AvatarImages.normalise(upload), StandardCharsets.ISO_8859_1);

        assertThat(stored).doesNotContain("GPS").doesNotContain("Exif").doesNotContain("Makeni");
    }

    @Test
    void anythingButAJpegOrPngIsRefusedOnThePhotoField() {
        assertRefused(gif(200, 200), "Choose a JPEG or PNG picture.");
        assertRefused("not a picture at all".getBytes(StandardCharsets.UTF_8), "This file isn't a picture we can read.");
        assertRefused(new byte[0], "Choose a picture to upload.");
    }

    @Test
    void aBrokenFileIsRefusedRatherThanStored() {
        byte[] whole = jpeg(400, 400, Color.PINK);
        byte[] cut = java.util.Arrays.copyOf(whole, 40);

        assertRefused(cut, "This file isn't a picture we can read.");
    }

    @Test
    void sizesOutsideTheLimitsAreRefusedBeforeDecoding() {
        assertRefused(png(AvatarImages.MAX_SIDE + 1, 100, Color.RED), "at most 2048 pixels across");
        assertRefused(png(63, 200, Color.RED), "at least 64 pixels across");
        assertRefused(new byte[AvatarImages.MAX_UPLOAD_BYTES + 1], "Choose one under 2 MB.");
    }

    private static void assertRefused(byte[] upload, String messagePart) {
        assertThatThrownBy(() -> AvatarImages.normalise(upload))
            .isInstanceOf(InvalidFieldException.class)
            .hasMessageContaining(messagePart)
            .satisfies(e -> assertThat(((InvalidFieldException) e).getField()).isEqualTo("photo"));
    }
}
