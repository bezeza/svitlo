package io.github.bezeza.svitlo;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ThemeTest {
    @Test
    public void newThemeIsLastSoSavedChoicesKeepWorking() {
        String[] old = {"Графіт і золото", "Перлина", "Північ", "Скло", "Японія"};
        assertEquals(6, Theme.ALL.length);
        for (int i = 0; i < old.length; i++) assertEquals(old[i], Theme.ALL[i].name);
        assertEquals("Midnight Energy", Theme.ALL[5].name);
    }

    @Test
    public void midnightEnergyColours() {
        Theme t = Theme.ALL[5];
        assertEquals(0xFF17243B, t.top);
        assertEquals(0xFF0B1220, t.bottom);
        assertEquals(0xFF17263D, t.chip);
        assertEquals(0xFF344966, t.edge);
        assertEquals(0xFF55D8F2, t.accent);
        assertEquals(0xFF42D6A0, t.on);
        assertEquals(0xFFFF6475, t.off);
        assertEquals(0xFFFFC45C, t.maybe);
        assertEquals(0xFF8995A8, t.unknown);
    }
}
