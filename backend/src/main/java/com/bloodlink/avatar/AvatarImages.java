package com.bloodlink.avatar;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Locale;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import com.bloodlink.web.error.InvalidFieldException;

/**
 * Turns an uploaded picture into the one shape BloodLink stores (Business Rule 41): a 256×256 JPEG made by the server
 * itself. The browser has already cropped and shrunk it, but nothing the browser sends is trusted:
 * <ul>
 *   <li>the format is recognised from the bytes, never from the Content-Type the request claims: JPEG or PNG only,
 *       the two Java reads with no extra library;</li>
 *   <li>the width and height are read from the file's header BEFORE the picture is decoded, and anything over
 *       {@link #MAX_SIDE} pixels a side is refused, so a "decompression bomb" (a small file that would expand to
 *       gigabytes in memory) can never be decoded on the 512 MB server;</li>
 *   <li>the picture is decoded and drawn afresh onto a plain white canvas, then encoded as a new JPEG. Nothing of the
 *       original file survives: its metadata (a phone photo's GPS position, camera, date) is dropped, and so is any
 *       other content hidden in the file.</li>
 * </ul>
 * Every refusal is a 400 on the {@code photo} field, worded for the person who chose the file.
 */
public final class AvatarImages {

    /** The stored photo's width and height, in pixels. */
    public static final int SIZE = 256;

    /** The largest upload accepted. The browser sends about 50 KB; this only bounds what any other caller can send. */
    public static final int MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

    /** The widest or tallest picture that will be decoded (16 MB of pixels at most). */
    public static final int MAX_SIDE = 2048;

    /** Smaller than this and the photo would only be a blur when enlarged. */
    public static final int MIN_SIDE = 64;

    /** JPEG quality of the stored photo: no visible loss at 256 px, about 15–30 KB. */
    private static final float JPEG_QUALITY = 0.86f;

    static {
        // Keep ImageIO's working data in memory: no temporary files on a server whose disk may be read-only.
        ImageIO.setUseCache(false);
    }

    private AvatarImages() {
    }

    /**
     * The stored form of an uploaded picture: its centre square, scaled to {@link #SIZE} pixels, re-encoded as JPEG.
     * Throws InvalidFieldException("photo", …) for anything that is not a usable JPEG or PNG.
     */
    public static byte[] normalise(byte[] upload) {
        if (upload == null || upload.length == 0) {
            throw invalid("Choose a picture to upload.");
        }
        if (upload.length > MAX_UPLOAD_BYTES) {
            throw invalid("This picture is too large. Choose one under 2 MB.");
        }
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(upload))) {
            Iterator<ImageReader> readers = in == null ? null : ImageIO.getImageReaders(in);
            if (readers == null || !readers.hasNext()) {
                throw unreadable();
            }
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                if (!format.equals("jpeg") && !format.equals("png")) {
                    throw invalid("Choose a JPEG or PNG picture.");
                }
                // Forward-only and metadata ignored: only the pixels are wanted, and nothing else is ever read.
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width > MAX_SIDE || height > MAX_SIDE) {
                    throw invalid("This picture is too large. Choose one at most " + MAX_SIDE + " pixels across.");
                }
                if (width < MIN_SIDE || height < MIN_SIDE) {
                    throw invalid("This picture is too small. Choose one at least " + MIN_SIDE + " pixels across.");
                }
                return encodeJpeg(centreSquare(reader.read(0)));
            } finally {
                reader.dispose();
            }
        } catch (InvalidFieldException refused) {
            throw refused;
        } catch (IOException | RuntimeException broken) {
            // A truncated or corrupt file, or a kind Java cannot decode (a CMYK JPEG, say): the same plain answer.
            throw unreadable();
        }
    }

    /**
     * The picture's centre square at {@link #SIZE} pixels, drawn on white (a transparent PNG would otherwise turn
     * black in a JPEG). Large pictures are halved step by step before the last step, which keeps edges smooth where
     * one big jump would make them jagged.
     */
    private static BufferedImage centreSquare(BufferedImage source) {
        int side = Math.min(source.getWidth(), source.getHeight());
        int left = (source.getWidth() - side) / 2;
        int top = (source.getHeight() - side) / 2;

        BufferedImage current = draw(source.getSubimage(left, top, side, side), side);
        int size = side;
        while (size / 2 >= SIZE) {
            size /= 2;
            current = draw(current, size);
        }
        return size == SIZE ? current : draw(current, SIZE);
    }

    /** A new opaque picture of size×size with the given one scaled into it, over a white background. */
    private static BufferedImage draw(BufferedImage image, int size) {
        BufferedImage target = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = target.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, size, size);
            g.drawImage(image, 0, 0, size, size, null);
        } finally {
            g.dispose();
        }
        return target;
    }

    /** Encodes a fresh JPEG with no metadata beyond the format's own header. */
    private static byte[] encodeJpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(32 * 1024);
        try (MemoryCacheImageOutputStream out = new MemoryCacheImageOutputStream(bytes)) {
            writer.setOutput(out);
            ImageWriteParam params = writer.getDefaultWriteParam();
            params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            params.setCompressionQuality(JPEG_QUALITY);
            writer.write(null, new IIOImage(image, null, null), params);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static InvalidFieldException unreadable() {
        return invalid("This file isn't a picture we can read. Choose a JPEG or PNG photo.");
    }

    private static InvalidFieldException invalid(String message) {
        return new InvalidFieldException("photo", message);
    }
}
