package io.github.bezeza.svitlo;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;

/** Японський візерунок на тлі віджета: хвилі, сонце, коі, маска кіцуне, пелюстки. Усе малюється кодом, без картинок. */
final class Motif {
    private Motif() {
    }

    /** Малює на тлі, не виходячи за округлі кути. Кольори напівпрозорі, щоб текст лишався читабельним. */
    static void japan(Canvas cv, Paint p, float w, float h) {
        Path clip = new Path();
        clip.addRoundRect(new RectF(0.75f, 0.75f, w - 0.75f, h - 0.75f), 24, 24, Path.Direction.CW);
        cv.save();
        cv.clipPath(clip);
        float u = Math.max(0.55f, Math.min(1.15f, Math.min(w / 320f, h / 130f)));
        sun(cv, p, w, h, u);
        waves(cv, p, w, h, u);
        if (h >= 110) { // на низьких віджетах риба й маска закрили б текст
            koi(cv, p, w * 0.06f, h * 0.80f, 70 * u, -8);
            koi(cv, p, w * 0.30f, h * 0.93f, 46 * u, -18);
            fox(cv, p, w - 44 * u - 10, h - 56 * u - 6, 44 * u);
        }
        petals(cv, p, w, h, u);
        cv.restore();
        p.setStyle(Paint.Style.FILL);
        p.setStrokeWidth(0);
    }

    private static void sun(Canvas cv, Paint p, float w, float h, float u) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(0x38E8503A);
        cv.drawCircle(w - 26 * u, 22 * u, 44 * u, p);
    }

    /** Сейгайха: ряди дуг, що перекриваються, як риб'яча луска або хвилі. */
    private static void waves(Canvas cv, Paint p, float w, float h, float u) {
        float r = 15 * u;
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(0.9f);
        p.setColor(0x26F0E8D8);
        float top = h * 0.58f;
        int row = 0;
        for (float cy = top; cy < h + r; cy += r * 0.5f, row++) {
            float shift = (row % 2) * r;
            for (float cx = -r + shift; cx < w + r; cx += 2 * r) {
                for (int ring = 1; ring <= 3; ring++) {
                    float rr = r * ring / 3f;
                    cv.drawArc(new RectF(cx - rr, cy - rr, cx + rr, cy + rr), 180, 180, false, p);
                }
            }
        }
        p.setStyle(Paint.Style.FILL);
    }

    /** Рибка коі, що пливе вправо. length — довжина тіла в dp, angle — нахил у градусах. */
    private static void koi(Canvas cv, Paint p, float x, float y, float length, float angle) {
        float s = length / 100f;
        cv.save();
        cv.translate(x, y);
        cv.rotate(angle);
        cv.scale(s, s);
        p.setStyle(Paint.Style.FILL);

        // хвіст і плавці
        Path tail = new Path();
        tail.moveTo(22, 15);
        tail.cubicTo(10, 6, 4, -2, -8, -4);
        tail.cubicTo(-2, 6, -2, 24, -8, 34);
        tail.cubicTo(4, 32, 10, 24, 22, 15);
        p.setColor(0x66FF8A4C);
        cv.drawPath(tail, p);
        Path fin = new Path();
        fin.moveTo(62, 24);
        fin.cubicTo(58, 34, 50, 40, 42, 40);
        fin.cubicTo(46, 34, 50, 28, 54, 24);
        p.setColor(0x55FF8A4C);
        cv.drawPath(fin, p);

        // тіло
        Path body = new Path();
        body.moveTo(100, 15);
        body.cubicTo(88, 0, 50, -2, 20, 12);
        body.cubicTo(18, 15, 18, 16, 20, 19);
        body.cubicTo(50, 34, 88, 32, 100, 15);
        body.close();
        p.setColor(0x80FF8A4C);
        cv.drawPath(body, p);

        // білі й червоні плями
        p.setColor(0x80FFF4E8);
        cv.drawOval(new RectF(36, 5, 60, 19), p);
        cv.drawOval(new RectF(66, 9, 82, 20), p);
        p.setColor(0x99E8503A);
        cv.drawOval(new RectF(52, 11, 70, 22), p);
        cv.drawOval(new RectF(26, 12, 38, 21), p);

        // око
        p.setColor(0xAA0A101C);
        cv.drawCircle(90, 12, 1.8f, p);
        cv.restore();
    }

    /** Маска кіцуне (лисиці): біла з червоними відмітками. */
    private static void fox(Canvas cv, Paint p, float x, float y, float width) {
        float s = width / 60f;
        cv.save();
        cv.translate(x, y + 8 * s);
        cv.scale(s, s);
        Path face = new Path();
        face.moveTo(30, 64);
        face.lineTo(2, 30);
        face.lineTo(4, 12);
        face.lineTo(8, -6);
        face.lineTo(24, 8);
        face.quadTo(30, 6, 36, 8);
        face.lineTo(52, -6);
        face.lineTo(56, 12);
        face.lineTo(58, 30);
        face.close();
        p.setStyle(Paint.Style.FILL);
        p.setColor(0x55F8F1E7);
        cv.drawPath(face, p);

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(1.8f);
        p.setColor(0xAAE8503A);
        Path marks = new Path();
        marks.moveTo(6, 32);
        marks.quadTo(14, 34, 22, 48);
        marks.moveTo(54, 32);
        marks.quadTo(46, 34, 38, 48);
        marks.moveTo(30, 10);
        marks.lineTo(30, 24);
        marks.moveTo(11, 22);
        marks.quadTo(18, 22, 25, 29);
        marks.moveTo(49, 22);
        marks.quadTo(42, 22, 35, 29);
        cv.drawPath(marks, p);
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setStyle(Paint.Style.FILL);
        p.setColor(0xAA0A101C);
        cv.drawCircle(30, 61, 2.2f, p);
        cv.restore();
    }

    /** Кілька пелюсток сакури, розкиданих по верхній половині. */
    private static void petals(Canvas cv, Paint p, float w, float h, float u) {
        float[][] spots = {{0.36f, 0.10f, 20}, {0.58f, 0.26f, -35}, {0.14f, 0.34f, 60}, {0.74f, 0.08f, 10}, {0.46f, 0.50f, -10}};
        p.setStyle(Paint.Style.FILL);
        p.setColor(0x66FFB7C5);
        for (float[] s : spots) {
            cv.save();
            cv.translate(w * s[0], h * s[1]);
            cv.rotate(s[2]);
            for (int i = 0; i < 5; i++) {
                cv.rotate(72);
                cv.drawOval(new RectF(-1.8f * u, -7f * u, 1.8f * u, 0), p);
            }
            cv.restore();
        }
    }
}
