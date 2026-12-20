package com.example.alaimobileapp

import com.example.alaimobileapp.Data.PriceVerdict
import com.example.alaimobileapp.Data.priceVerdict
import org.junit.Assert.assertEquals
import org.junit.Test

class PriceVerdictTest {
    @Test
    fun `the API decides what is overpriced`() {
        assertEquals(PriceVerdict.OVERPRICED, priceVerdict(12.0, overvalued = true))
        // 8% above is not overpriced for the API (its limit is 10%), so the app agrees
        assertEquals(PriceVerdict.FAIR, priceVerdict(8.0, overvalued = false))
    }

    @Test
    fun `well below the estimate is good value`() {
        assertEquals(PriceVerdict.GOOD_VALUE, priceVerdict(-6.0, overvalued = false))
        assertEquals(PriceVerdict.FAIR, priceVerdict(-5.0, overvalued = false))
    }
}
