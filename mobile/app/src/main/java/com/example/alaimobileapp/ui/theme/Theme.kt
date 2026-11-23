package com.example.alaimobileapp.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/**
 * Colours from the Figma wireframe. `secondary` is the dark emerald used for the
 * highlighted cards (approval likelihood, active application).
 */
private val LightColorScheme = lightColorScheme(
    primary = Emerald600,
    onPrimary = Color.White,
    primaryContainer = Emerald100,
    onPrimaryContainer = Emerald800,
    inversePrimary = Emerald300,
    secondary = Emerald800,
    onSecondary = Color.White,
    secondaryContainer = Emerald50,
    onSecondaryContainer = Emerald700,
    tertiary = Emerald400,
    onTertiary = Slate950,
    tertiaryContainer = Emerald200,
    onTertiaryContainer = Emerald900,
    background = Mint,
    onBackground = Slate950,
    surface = Mint,
    onSurface = Slate950,
    surfaceVariant = Slate100,
    onSurfaceVariant = Slate500,
    surfaceTint = Emerald600,
    surfaceBright = Color.White,
    surfaceDim = Slate100,
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color.White,
    surfaceContainer = Color.White,
    surfaceContainerHigh = Slate50,
    surfaceContainerHighest = Color.White,
    outline = Slate300,
    outlineVariant = Slate200,
    error = Rose600,
    onError = Color.White
)

private val DarkColorScheme = darkColorScheme(
    primary = Emerald400,
    onPrimary = Emerald950,
    primaryContainer = Emerald800,
    onPrimaryContainer = Emerald100,
    inversePrimary = Emerald600,
    secondary = Emerald800,
    onSecondary = Color.White,
    secondaryContainer = Emerald900,
    onSecondaryContainer = Emerald200,
    tertiary = Emerald300,
    onTertiary = Emerald950,
    background = Slate950,
    onBackground = Slate50,
    surface = Slate950,
    onSurface = Slate50,
    surfaceVariant = Slate800,
    onSurfaceVariant = Slate400,
    surfaceTint = Emerald400,
    surfaceContainerLowest = Slate950,
    surfaceContainerLow = Slate900,
    surfaceContainer = Slate900,
    surfaceContainerHigh = Slate800,
    surfaceContainerHighest = Slate900,
    outline = Slate500,
    outlineVariant = Slate700,
    error = Rose400,
    onError = Slate950
)

// Rounded corners like the wireframe (rounded-xl / 2xl / 3xl)
private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(20.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(28.dp)
)

@Composable
fun ALAiMobileAppTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    // No dynamic (wallpaper) colours: the app always uses the wireframe's palette.
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme,
        typography = Typography,
        shapes = AppShapes,
        content = content
    )
}
