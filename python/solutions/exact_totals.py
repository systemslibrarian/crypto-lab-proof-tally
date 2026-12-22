def recover(oracle) -> int:
    target = oracle.info()["target"]

    # Ask for the full total, and for the same total with zero in place of the target's value.
    full = oracle.exact_total()
    replaced = oracle.exact_total(target)

    # The other eleven values are in both totals, so the subtraction removes them.
    return full - replaced
