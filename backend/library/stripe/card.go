//
// Date: 5/2/2020
// Author(s): Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	stripe "github.com/stripe/stripe-go/v87"
)

// AddCreditCardByToken puts a card on a customer and returns the card's id. The first card becomes the
// one that is charged. A later one is charged once the cards before it are deleted.
func AddCreditCardByToken(custID string, token string) (string, error) {
	client, err := Client()

	if err != nil {
		return "", err
	}

	ctx, cancel := Context()
	defer cancel()

	card, err := client.V1Cards.Create(ctx, &stripe.CardCreateParams{
		Customer: stripe.String(custID),
		Token:    stripe.String(token),
	})

	if err != nil {
		return "", err
	}

	return card.ID, nil
}

// ListAllCreditCards returns the ids of all cards on file.
func ListAllCreditCards(custID string) ([]string, error) {
	client, err := Client()

	if err != nil {
		return nil, err
	}

	ctx, cancel := Context()
	defer cancel()

	params := &stripe.CardListParams{Customer: stripe.String(custID)}
	params.Limit = stripe.Int64(100)

	cards := []string{}

	for card, err := range client.V1Cards.List(ctx, params).All(ctx) {
		if err != nil {
			return nil, err
		}

		cards = append(cards, card.ID)
	}

	return cards, nil
}

// DeleteCreditCard takes a card off a customer.
func DeleteCreditCard(custID string, cardID string) error {
	client, err := Client()

	if err != nil {
		return err
	}

	ctx, cancel := Context()
	defer cancel()

	_, err = client.V1Cards.Delete(ctx, cardID, &stripe.CardDeleteParams{Customer: stripe.String(custID)})

	return err
}
