PAIRS = 200  # 200 full totals and 200 replaced totals: together the 400 noisy totals of one game


def recover(oracle) -> int:
    info = oracle.info()
    low, high = info["possible_units"]

    # The same subtraction as with exact totals, but with many totals of each kind.
    full = oracle.noisy_totals(PAIRS)
    replaced = oracle.noisy_totals(PAIRS, info["target"])

    # The noise is above zero as often as below zero, so most of it cancels in an average.
    estimate = (sum(full) - sum(replaced)) / PAIRS
    print("estimate:", estimate)

    # The target has one of two values. Choose the one that is closer to the estimate.
    return high if estimate > (low + high) / 2 else low
