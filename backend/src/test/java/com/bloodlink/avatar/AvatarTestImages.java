package com.bloodlink.avatar;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;

import javax.imageio.ImageIO;

/** Pictures made in memory for the profile photo tests (Business Rule 41). */
public final class AvatarTestImages {

    private AvatarTestImages() {
    }

    /** A width×height PNG: the left half one colour, the right half another, so a centre crop can be told apart. */
    public static byte[] png(int width, int height, Color left, Color right) {
        return encode(halves(width, height, left, right, BufferedImage.TYPE_INT_RGB), "png");
    }

    /** A width×height PNG of one colour. */
    public static byte[] png(int width, int height, Color colour) {
        return png(width, height, colour, colour);
    }

    /** A fully transparent PNG, to show the stored photo is drawn on white rather than black. */
    public static byte[] transparentPng(int width, int height) {
        return encode(new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB), "png");
    }

    /** A width×height JPEG of one colour. */
    public static byte[] jpeg(int width, int height, Color colour) {
        return encode(halves(width, height, colour, colour, BufferedImage.TYPE_INT_RGB), "jpeg");
    }

    /** A GIF, a real picture in a format BloodLink does not accept. */
    public static byte[] gif(int width, int height) {
        return encode(halves(width, height, Color.RED, Color.RED, BufferedImage.TYPE_INT_RGB), "gif");
    }

    /**
     * The JPEG with an Exif block inserted after its start marker, holding the text a phone's GPS position would
     * leave in a photo; the stored photo must contain none of it.
     */
    public static byte[] withGpsMetadata(byte[] jpeg) {
        byte[] payload = ("Exif\0\0GPSLatitude 8.8833N GPSLongitude 12.0500W Makeni").getBytes(StandardCharsets.ISO_8859_1);
        int length = payload.length + 2;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, 2); // FF D8: start of image
        out.write(0xFF);
        out.write(0xE1); // APP1, where Exif lives
        out.write(length >> 8);
        out.write(length & 0xFF);
        out.write(payload, 0, payload.length);
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }

    /** Decodes stored bytes back to pixels, for checking size and colours. */
    public static BufferedImage decode(byte[] bytes) {
        try {
            return ImageIO.read(new ByteArrayInputStream(bytes));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** True when the two colours are within a JPEG's small rounding of each other. */
    public static boolean near(int rgb, Color expected) {
        Color actual = new Color(rgb);
        return Math.abs(actual.getRed() - expected.getRed()) < 24
            && Math.abs(actual.getGreen() - expected.getGreen()) < 24
            && Math.abs(actual.getBlue() - expected.getBlue()) < 24;
    }

    private static BufferedImage halves(int width, int height, Color left, Color right, int type) {
        BufferedImage image = new BufferedImage(width, height, type);
        Graphics2D g = image.createGraphics();
        g.setColor(left);
        g.fillRect(0, 0, width / 2, height);
        g.setColor(right);
        g.fillRect(width / 2, 0, width - width / 2, height);
        g.dispose();
        return image;
    }

    private static byte[] encode(BufferedImage image, String format) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!ImageIO.write(image, format, out)) throw new IllegalStateException("No writer for " + format);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
