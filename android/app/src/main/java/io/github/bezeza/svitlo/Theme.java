package io.github.bezeza.svitlo;

/** Кольори віджета. Порядок у ALL зберігається в налаштуваннях, нові теми додавати в кінець. */
final class Theme {
    final String name;
    final int top, bottom, edge, text, soft, faint, accent, on, off, maybe, unknown, chip;
    /** Колір написів-попереджень: жовтий «можливо» на світлому тлі майже не видно. */
    final int warn;
    /** Чи малювати на тлі візерунок (японський мотив). */
    final boolean motif;

    private Theme(String name, int top, int bottom, int edge, int text, int soft, int faint, int accent,
                  int on, int off, int maybe, int unknown, int chip, boolean motif) {
        this(name, top, bottom, edge, text, soft, faint, accent, on, off, maybe, unknown, chip, motif, maybe);
    }

    private Theme(String name, int top, int bottom, int edge, int text, int soft, int faint, int accent,
                  int on, int off, int maybe, int unknown, int chip, boolean motif, int warn) {
        this.warn = warn;
        this.name = name;
        this.top = top;
        this.bottom = bottom;
        this.edge = edge;
        this.text = text;
        this.soft = soft;
        this.faint = faint;
        this.accent = accent;
        this.on = on;
        this.off = off;
        this.maybe = maybe;
        this.unknown = unknown;
        this.chip = chip;
        this.motif = motif;
    }

    static final Theme[] ALL = {
        new Theme("Графіт і золото", 0xFF1C1E24, 0xFF0B0C0F, 0x59D9B877, 0xFFF7F3EA, 0xFFC9C3B6, 0xFF8A857A,
            0xFFD9B877, 0xFFEDE8DC, 0xFFE0525A, 0xFFF2B84B, 0xFF383A40, 0x14FFFFFF, false),
        // сірий, золото й попередження темніші, ніж були: контраст на світлому тлі не менше 4,5 : 1
        new Theme("Перлина", 0xFFFFFFFF, 0xFFF0EDE6, 0x40A8843F, 0xFF16181D, 0xFF4A4E57, 0xFF62666F,
            0xFF80622A, 0xFFD5D9E0, 0xFFD93D47, 0xFFEBA417, 0xFFE9E9EC, 0x0F000000, false, 0xFF9A5B00),
        new Theme("Північ", 0xFF17284A, 0xFF080E1F, 0x4D7FB2FF, 0xFFF2F6FF, 0xFFB9C8E6, 0xFF7C8DB0,
            0xFF6FD3FF, 0xFFE6EEFF, 0xFFFF5D6C, 0xFFFFC857, 0xFF2A3858, 0x1AFFFFFF, false),
        new Theme("Скло", 0x99202228, 0x99101114, 0x33FFFFFF, 0xFFFFFFFF, 0xFFE2E4E8, 0xFFB4B8C0,
            0xFFFFFFFF, 0xFFF4F5F7, 0xFFFF5A5F, 0xFFFFC53D, 0x55FFFFFF, 0x24FFFFFF, false),
        // Індиго, золото й кіновар; на тлі хвилі, коі, маска кіцуне, сонце й пелюстки сакури
        new Theme("Японія", 0xFF1E2C48, 0xFF0A101C, 0x66E8503A, 0xFFF8F1E7, 0xFFDACFBD, 0xFF9A8E7E,
            0xFFE9B949, 0xFFF0E8D8, 0xFFE8503A, 0xFFFFB84D, 0xFF2F3B57, 0x1CFFFFFF, true),
        // Нічне небо, холодний ціан і чіткі зелений, червоний, бурштиновий; рамка й чіп непрозорі
        new Theme("Midnight Energy", 0xFF17243B, 0xFF0B1220, 0xFF344966, 0xFFF4F7FC, 0xFFB7C5D9, 0xFF8293AA,
            0xFF55D8F2, 0xFF42D6A0, 0xFFFF6475, 0xFFFFC45C, 0xFF8995A8, 0xFF17263D, false),
    };
}
