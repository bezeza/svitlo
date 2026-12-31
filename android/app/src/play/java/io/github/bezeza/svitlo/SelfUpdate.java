package io.github.bezeza.svitlo;

import android.app.Activity;
import android.view.View;
import android.widget.Button;

/** У Google Play застосунок оновлює лише сам Play, тому кнопки оновлення тут нема. */
final class SelfUpdate {
    private final Button button;

    SelfUpdate(Activity a, Button button) {
        this.button = button;
    }

    void show() {
        button.setVisibility(View.GONE);
    }
}
